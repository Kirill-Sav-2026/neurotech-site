const $=s=>document.querySelector(s),$$=s=>document.querySelectorAll(s);

/* Хранилище: если браузер запрещает localStorage, данные живут до закрытия вкладки */
const store=(()=>{try{localStorage.setItem('_t','1');localStorage.removeItem('_t');return localStorage}catch{const m=new Map();return{getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)}}})();
const read=(k,d)=>{try{return JSON.parse(store.getItem(k))??d}catch{return d}};
const write=(k,v)=>store.setItem(k,JSON.stringify(v));

/* Меню */
const nav=$('#nav'),burger=$('#burger');
const menu=o=>{nav.classList.toggle('open',o);burger.setAttribute('aria-expanded',o)};
burger.addEventListener('click',()=>menu(!nav.classList.contains('open')));
nav.addEventListener('click',e=>{if(e.target.closest('a'))menu(false)});
document.addEventListener('keydown',e=>{if(e.key==='Escape')menu(false)});

/* Данные: Google Таблица через API из config.js, без адреса — демо в браузере */
const API=window.NT_API||'';
document.documentElement.dataset.mode=API?'live':'demo';
const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
const random=n=>hex(crypto.getRandomValues(new Uint8Array(n)));
// Пароль клиента браузер не покидает: отправляется только вычисленный из него ключ
async function passKey(login,pass){
  const e=new TextEncoder(),k=await crypto.subtle.importKey('raw',e.encode(pass),'PBKDF2',false,['deriveBits']);
  return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:e.encode('neurotech:'+login),iterations:210000},k,256));
}
// Вход по почте: скрипт таблицы принимает короткий логин, поэтому получаем его из адреса
const emailLogin=async m=>'u-'+hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(m))).slice(0,24);
class ApiError extends Error{}
const S=['заявка принята','диагностика','согласование цены и срока','сборка / ремонт','проверка и тесты','готово к выдаче'];
const stage=o=>S[Math.min(Math.floor((Date.now()-o.t)/60000),S.length-1)];
const demo={
  users:()=>new Map(read('nt_demo_users',[])),
  profile(l){const u=this.users().get(l);return u?{name:u.name,promo:u.promo,promoUsed:!!u.used,orders:u.orders.map(n=>{const o=read(n,{});return{n,type:o.type,status:stage(o)}})}:null},
  register(d){const a=this.users();if(a.has(d.login))throw new ApiError('Эта почта уже зарегистрирована. Войдите в аккаунт.');
    a.set(d.login,{name:d.name,email:d.email,key:d.key,promo:'NT25-'+random(3).toUpperCase(),orders:[]});write('nt_demo_users',[...a]);return{token:d.login,user:this.profile(d.login)}},
  login(d){if(this.users().get(d.login)?.key!==d.key)throw new ApiError('Неверная почта или пароль.');return{token:d.login,user:this.profile(d.login)}},
  adminLogin(){throw new ApiError('В демо-режиме вход администратора недоступен.')},
  me(d){return{user:this.profile(d.token)}},logout(){return{}},
  order(d){const a=this.users(),u=a.get(d.token);
    if(d.promo){if(!u)throw new ApiError('Чтобы применить промокод, войдите в аккаунт.');if(d.promo!==u.promo)throw new ApiError('Промокод не найден. Проверьте его в личном кабинете.');if(d.type!=='Сборка ПК')throw new ApiError('Этот промокод действует только на сборку ПК.');if(u.used)throw new ApiError('Этот промокод уже использован.');u.used=true}
    let n;do n='NT-'+Math.floor(1000+Math.random()*9000);while(store.getItem(n));
    write(n,{type:d.type,t:Date.now()});if(u){u.orders.unshift(n);write('nt_demo_users',[...a])}return{n}},
  status(d){const n=d.n.toUpperCase(),o=/^NT-\d{4}$/.test(n)?read(n,null):null;if(!o)throw new ApiError('Заказ не найден. В демо-версии доступны только заявки, созданные в этом браузере.');return{n,status:stage(o)}}
};
const TOKEN=API?'nt_token':'nt_demo_token';
async function api(action,d={}){
  const q={...d,action,token:store.getItem(TOKEN)||''};
  if(!API)return demo[action](q);
  let r;
  try{r=await(await fetch(API,{method:'POST',body:JSON.stringify(q),signal:AbortSignal.timeout(45000)})).json()}
  catch{throw new ApiError('Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.')}
  if(r.error)throw new ApiError({'Такой логин уже занят.':'Эта почта уже зарегистрирована. Войдите в аккаунт.','Неверный логин или пароль.':action==='adminLogin'?r.error:'Неверная почта или пароль.'}[r.error]||r.error);
  return r;
}
const fail=e=>e instanceof ApiError?e.message:'Не удалось выполнить действие в этом браузере. Откройте сайт по адресу https://.';
async function busy(btn,out,fn){
  if(btn.disabled)return;const t=btn.textContent;btn.disabled=true;btn.textContent='Подождите…';out.textContent='';
  try{await fn()}catch(e){out.textContent=fail(e)}finally{btn.disabled=false;btn.textContent=t}
}

/* Рабочее пространство: адрес #desk, открывается только админу. Права проверяет сервер, данных анализа в коде сайта нет */
function route(){
  const on=location.hash==='#desk'&&!!user?.admin;
  $('#main').hidden=on;$('#desk').hidden=!on;
  if(on){$('#deskName').textContent=user.name;scrollTo(0,0)}else clearDesk();
}
addEventListener('hashchange',()=>{
  route();if(location.hash==='#desk'){if(!user)openAuth('login');return}
  if(location.hash.length>1)document.getElementById(location.hash.slice(1))?.scrollIntoView();else scrollTo(0,0);
});

/* Вход, регистрация, кабинет */
const dlg=$('#auth'),reqForm=$('#req');
let user=null;
function setUser(u){
  user=u;
  $('#accountBtn').textContent=u?u.name:'Войти';
  $('#promoBtn').textContent=u?'Показать промокод':'Получить промокод';
  $('#promoBtn').hidden=!!u?.admin;
  $('#guest').hidden=!!u;$('#cab').hidden=!u;
  dlg.setAttribute('aria-labelledby',u?'cabT':'authT');
  if(calcCode&&(calcCode!==u?.promo||u.promoUsed))setCode('');
  route();
  if(!u)return;
  $('#codeBox').hidden=!u.promo||u.promoUsed;$('#usedCode').hidden=!u.promoUsed;$('#usedCode').textContent=`Промокод ${u.promo} уже использован в заявке.`;$('#noCode').hidden=!!u.promo||!!u.admin;
  $('#cabName').textContent=u.name;$('#cabCode').textContent=u.promo;
  const rows=u.orders.length?u.orders.map(o=>`${o.n} — ${o.type}: ${o.status}`):['Заявок пока нет. Отправьте первую через форму на сайте.'];
  $('#orders').replaceChildren(...rows.map(t=>{const li=document.createElement('li');li.textContent=t;return li}));
}
async function refresh(){
  if(!store.getItem(TOKEN))return;
  try{const u=(await api('me')).user;if(!u)store.removeItem(TOKEN);setUser(u)}catch{/* нет связи: оставляем текущий вид */}
}
function mode(m){
  $$('[data-auth]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.auth===m));
  $('#loginF').hidden=m!=='login';$('#regF').hidden=m!=='reg';
  $('#authT').textContent=m==='login'?'Вход в кабинет':'Регистрация';$('#authErr').textContent='';
}
const openAuth=m=>{menu(false);mode(m);dlg.showModal();if(user)refresh()};
$('#accountBtn').addEventListener('click',()=>{if(user?.admin&&$('#desk').hidden)location.hash='desk';else openAuth('login')});
$('#promoBtn').addEventListener('click',()=>openAuth('reg'));
$$('[data-auth]').forEach(b=>b.addEventListener('click',()=>mode(b.dataset.auth)));
$$('[data-close]').forEach(b=>b.addEventListener('click',()=>b.closest('dialog').close()));
$$('dialog').forEach(dlg=>dlg.addEventListener('click',e=>{if(e.target===dlg){const r=dlg.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dlg.close()}}));
function authForm(sel,action){
  $(sel).addEventListener('submit',e=>{
    e.preventDefault();const f=e.target,d=Object.fromEntries(new FormData(f)),email=d.email.trim().toLowerCase();
    busy(f.querySelector('.btn'),$('#authErr'),async()=>{
      if(action==='register'&&!d.name.trim())throw new ApiError('Укажите имя.');
      if(action==='register'&&d.pass!==d.pass2)throw new ApiError('Пароли не совпадают.');
      const admin=action==='login'&&email==='админ';
      if(!admin&&!email.includes('@'))throw new ApiError('Введите почту полностью, например name@example.com.');
      const login=await emailLogin(email);
      const r=admin?await api('adminLogin',{pass:d.pass}):await api(action,{login,key:await passKey(login,d.pass),...(action==='register'?{name:d.name.trim(),email}:{})});
      store.setItem(TOKEN,r.token);f.reset();setUser(r.user);
      if(r.user.admin){dlg.close();location.hash='desk'}
      if(action==='register'&&r.user.promo){$('#giftCode').textContent=r.user.promo;$('#copyCode').textContent='Скопировать';dlg.close();$('#gift').showModal()}
    });
  });
}
authForm('#regF','register');authForm('#loginF','login');
$('#logout').addEventListener('click',()=>{api('logout').catch(()=>{});store.removeItem(TOKEN);if(location.hash==='#desk')history.replaceState(null,'',location.pathname);reqForm.elements.promo.value='';if(quote?.code)setQuote(null);mode('login');setUser(null)});
$('#copyCode').addEventListener('click',async e=>{
  const b=e.currentTarget;
  try{await navigator.clipboard.writeText(user.promo);b.textContent='Скопировано'}catch{getSelection().selectAllChildren($('#giftCode'));b.textContent='Код выделен, скопируйте его'}
});
$$('[data-usecalc]').forEach(b=>b.addEventListener('click',()=>{b.closest('dialog').close();applyCode(user.promo);$('#calc').scrollIntoView()}));
$('#useCode').addEventListener('click',()=>{
  reqForm.elements.promo.value=user.promo;setType('Сборка ПК');
  if(!reqForm.elements.name.value)reqForm.elements.name.value=user.name;
  dlg.close();$('#request').scrollIntoView();
});

/* Забытая галочка: просим поставить её, но не ставим за клиента, согласие он даёт сам */
let agreeBox=null;
$$('.check input').forEach(c=>c.addEventListener('invalid',e=>{
  e.preventDefault();
  if([...c.form.elements].some(x=>x!==c&&x.willValidate&&!x.validity.valid))return; // сначала браузер подскажет про пустые поля
  agreeBox=c;$('#agree').showModal();
  if(!matchMedia('(prefers-reduced-motion:reduce)').matches)$('#agreeV').play().catch(()=>{});
}));
$('#agree').addEventListener('close',()=>{$('#agreeV').pause();agreeBox?.focus()});

/* Характеристики: набор полей зависит от типа заявки, data-col совпадает со столбцом листа «Детали заявок» */
let quote=null;
function setQuote(q){quote=q;$('#quote').hidden=!q;$('#quoteText').textContent=q?'К заявке приложен расчёт. '+q.text:''}
function syncType(){
  const type=reqForm.elements.type.value;
  $$('#spec [data-for]').forEach(l=>{const on=l.dataset.for.split('|').includes(type);l.hidden=!on;l.querySelector('[data-col]').disabled=!on});
  if(type!=='Сборка ПК')setQuote(null);
}
function setType(v){reqForm.elements.type.value=v;syncType()}
function details(){
  const o={};
  $$('#spec [data-col]:not(:disabled)').forEach(x=>{const v=x.value.trim();if(v)o[x.dataset.col]='num'in x.dataset?Number(v.replace(/\D/g,'')):v});
  return o;
}
$$('#spec [data-num]').forEach(x=>x.addEventListener('input',()=>{const v=x.value.replace(/\D/g,'');x.value=v?num(Number(v)):''}));
$('#quoteOff').addEventListener('click',()=>setQuote(null));
reqForm.elements.type.addEventListener('change',syncType);
reqForm.addEventListener('reset',()=>setTimeout(()=>{setQuote(null);syncType()}));

/* Заявки и статус */
$$('[data-type]').forEach(a=>a.addEventListener('click',()=>setType(a.dataset.type)));
reqForm.addEventListener('submit',e=>{
  e.preventDefault();const d=Object.fromEntries(new FormData(reqForm)),msg=$('#msg');d.promo=d.promo.trim().toUpperCase();
  busy(reqForm.querySelector('.btn:not([type=button])'),msg,async()=>{
    if(quote?.code&&quote.code!==d.promo)throw new ApiError('В расчёте учтён промокод. Верните его в поле или уберите расчёт.');
    const spec=details(),own=d.text.trim();
    // text: краткая сводка для листа «Заявки»; comment и details: полные данные для «Детали заявок»
    const text=[own,quote?.text,Object.entries(spec).map(([k,v])=>`${k}: ${typeof v==='number'?num(v):v}`).join('; ')].filter(Boolean).join('\n').slice(0,1000);
    const {n}=await api('order',{...d,text,comment:own,details:{...spec,...quote?.data}});
    msg.textContent=`Заявка ${n} принята${API?'':' (демо-режим)'}.${d.promo?' Скидка 25% на сборку применена.':''} Сохраните номер: по нему можно проверить статус на этой странице.`;
    reqForm.reset();refresh();
  });
});
/* Музыка: включается только по нажатию, файл до этого не загружается. Чтобы сменить трек, замените assets/track.mp3 и подписи */
const track=$('#track'),musicB=$('#musicB');let musicTimer;
function musicState(on,note){
  musicB.setAttribute('aria-pressed',on);musicB.title=on?'Выключить музыку':'Включить музыку';
  $('#musicT').textContent=note;clearTimeout(musicTimer);musicTimer=setTimeout(()=>{$('#musicT').textContent=''},4000);
}
musicB.addEventListener('click',async()=>{
  if(musicB.getAttribute('aria-pressed')==='true'){track.pause();return}
  track.volume=.5;musicState(true,'Mike Klubnika — General Release');
  try{await track.play()}catch(e){if(e.name!=='AbortError')musicState(false,'Не удалось включить музыку. Попробуйте ещё раз.')}
});
track.addEventListener('pause',()=>musicState(false,'Музыка выключена'));
track.addEventListener('play',()=>{musicB.setAttribute('aria-pressed',true)});

/* Написать нам: сообщение попадает в те же листы, что и заявки, с типом «Вопрос» */
$$('[data-write]').forEach(b=>b.addEventListener('click',()=>{
  menu(false);$('#writeMsg').textContent='';const f=$('#writeF').elements;if(user&&!user.admin&&!f.name.value)f.name.value=user.name;$('#write').showModal();
}));
$('#writeF').addEventListener('submit',e=>{
  e.preventDefault();const f=e.target,d=Object.fromEntries(new FormData(f)),out=$('#writeMsg');
  busy(f.querySelector('.btn'),out,async()=>{
    const send=(type,text)=>api('order',{name:d.name,phone:d.phone,type,text,comment:text,promo:''});
    let r;
    try{r=await send('Вопрос',d.text.trim())}
    catch(err){ // скрипт до версии 7 не знает тип «Вопрос»
      if(err.message!=='Выберите тип заявки.')throw err;
      r=await send('Ремонт / диагностика','Вопрос через «Написать нам»: '+d.text.trim());
    }
    f.reset();out.textContent=`Сообщение отправлено${API?'':' (демо-режим)'}, номер ${r.n}. По нему можно проверить статус на сайте.`;refresh();
  });
});
$('#chk').addEventListener('submit',e=>{
  e.preventDefault();const st=$('#st');
  busy(e.target.querySelector('.btn'),st,async()=>{const r=await api('status',{n:$('#num').value.trim()});st.textContent=`${r.n}: ${r.status}${API?'':' (демо: этап меняется раз в минуту)'}`});
});

/* Кредитный калькулятор: сроки и ставки по образцу compshop.store/credit_calculator (24.12.2026) */
const INST=[[3,4],[4,5],[5,6],[6,6.5],[8,8.5],[9,9.5],[10,10],[12,12],[15,15],[18,18],[24,24],[30,30],[36,36]];
const CREDIT=[3,6,9,12,15,18,21,24],RATE=35,MAX=500000;
const num=v=>v.toLocaleString('ru-RU'),rub=v=>num(v)+' ₽';
let program='inst',calcCode='',last={};
const DISCOUNT=.25;
const sum=$('#sum'),term=$('#term'),amount=()=>Math.min(Number(sum.value.replace(/\D/g,''))||0,MAX);
const work=$('#work'),workSum=()=>Math.min(Number(work.value.replace(/\D/g,''))||0,amount());
// Скидка только на работу по сборке; код проверяется по аккаунту, при заявке его повторно проверяет сервер
const discount=()=>calcCode?Math.round(workSum()*DISCOUNT):0;
function setCode(code,msg='Действует в аккаунте клиента: войдите и введите свой код.',cls=''){
  calcCode=code;$('#calcCode').value=code||(cls?$('#calcCode').value:'');const m=$('#calcMsg');m.textContent=msg;m.className='note '+cls;calc();
}
function applyCode(v){
  const code=v.trim().toUpperCase();
  if(!code)return setCode('','Введите промокод.','bad');
  if(!user)return setCode('','Чтобы применить промокод, войдите в аккаунт.','bad');
  if(code!==user.promo)return setCode('','Промокод не найден. Проверьте его в личном кабинете.','bad');
  if(user.promoUsed)return setCode('','Этот промокод уже использован.','bad');
  setCode(code,'Промокод применён: −25% на работу по сборке.','ok');
}
$('#calcPromo').addEventListener('submit',e=>{e.preventDefault();applyCode($('#calcCode').value)});
work.addEventListener('input',()=>{const v=workSum();work.value=v?num(v):'';calc()});
function calc(){
  const d=discount(),a=amount()-d,inst=program==='inst',i=+term.value,m=inst?INST[i][0]:CREDIT[i];let pay,total;
  if(inst){total=Math.round(a*(1+INST[i][1]/100));pay=Math.round(total/m)}
  else{const r=RATE/1200,p=(1+r)**m;pay=Math.round(a*r*p/(p-1));total=pay*m}
  const pct=a?(total-a)/a*100:0;
  last={'Программа':inst?'Рассрочка':'Кредит','Сумма, ₽':a+d,'Работа по сборке, ₽':workSum(),'Скидка, ₽':d,'Сумма со скидкой, ₽':a,'Срок, мес.':m,'Ставка':inst?INST[i][1].toLocaleString('ru-RU')+'%':RATE+'% годовых','Платёж в месяц, ₽':pay,'Сумма к выплате, ₽':total};
  $('#discRow').hidden=$('#netRow').hidden=!d;$('#disc').textContent='−'+rub(d);$('#net').textContent=rub(a);
  $('#termOut').textContent=m+' мес.';term.setAttribute('aria-valuetext',m+' мес.');
  $('#pay').textContent=rub(pay);$('#total').textContent=rub(total);
  $('#over').textContent=`${rub(total-a)} / ${pct.toLocaleString('ru-RU',{maximumFractionDigits:2})}%`;
  $('#rateL').textContent=inst?'Комиссия банка':'Кредитная ставка';$('#rate').textContent=inst?INST[i][1].toLocaleString('ru-RU')+'%':RATE+'% годовых';
  $('#tMin').textContent='3 мес.';$('#tMax').textContent=(inst?36:24)+' мес.';
}
sum.addEventListener('input',()=>{const a=amount();sum.value=a?num(a):'';calc()});
term.addEventListener('input',calc);
$$('.calc [data-mode]').forEach(b=>b.addEventListener('click',()=>{
  program=b.dataset.mode;$$('.calc [data-mode]').forEach(x=>x.setAttribute('aria-pressed',x===b));
  term.max=(program==='inst'?INST:CREDIT).length-1;term.value=0;calc();
}));
$('#calcReq').addEventListener('click',()=>{
  setType('Сборка ПК');
  const d=discount();if(calcCode)reqForm.elements.promo.value=calcCode;
  const text=`${program==='inst'?'Рассрочка':'Кредит'}: ${rub(amount()-d)}${d?` (со скидкой ${rub(d)} по промокоду)`:''} на ${$('#termOut').textContent}, платёж около ${$('#pay').textContent} в месяц.`;
  setQuote({text,code:d?calcCode:'',data:{...last}});
});

$('#year').textContent=new Date().getFullYear();
calc();syncType();
refresh().then(()=>{if(location.hash==='#desk'&&!user)openAuth('login')});
