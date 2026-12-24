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

/* Аккаунты. Демо: всё хранится в браузере. Для реальных клиентов нужен сервер. */
const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
const random=n=>hex(crypto.getRandomValues(new Uint8Array(n)));
async function hash(pass,salt){
  const e=new TextEncoder(),k=await crypto.subtle.importKey('raw',e.encode(pass),'PBKDF2',false,['deriveBits']);
  return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:e.encode(salt),iterations:210000},k,256));
}
const users=()=>new Map(read('nt_users',[]));
const current=()=>users().get(store.getItem('nt_session'))||null;
const dlg=$('#auth'),reqForm=$('#req');

function render(){
  const u=current();
  $('#accountBtn').textContent=u?u.name:'Войти';
  $('#promoBtn').textContent=u?'Показать промокод':'Получить промокод';
  $('#guest').hidden=!!u;$('#cab').hidden=!u;
  dlg.setAttribute('aria-labelledby',u?'cabName':'authT');
  if(!u)return;
  $('#cabName').textContent=u.name;$('#cabCode').textContent=u.promo;
  const list=u.orders.map(n=>{const o=read(n,null),li=document.createElement('li');li.textContent=o?`${n} — ${o.type}. ${stage(o)}`:n;return li});
  if(!list.length){const li=document.createElement('li');li.textContent='Заявок пока нет. Отправьте первую через форму на сайте.';list.push(li)}
  $('#orders').replaceChildren(...list);
}
function mode(m){
  $$('[data-auth]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.auth===m));
  $('#loginF').hidden=m!=='login';$('#regF').hidden=m!=='reg';
  $('#authT').textContent=m==='login'?'Вход в кабинет':'Регистрация';$('#authErr').textContent='';
}
const open=m=>{menu(false);mode(m);render();dlg.showModal()};
$('#accountBtn').addEventListener('click',()=>open('login'));
$('#promoBtn').addEventListener('click',()=>open('reg'));
$$('[data-auth]').forEach(b=>b.addEventListener('click',()=>mode(b.dataset.auth)));
$('[data-close]').addEventListener('click',()=>dlg.close());
dlg.addEventListener('click',e=>{if(e.target===dlg){const r=dlg.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dlg.close()}});

function authForm(sel,fn){
  $(sel).addEventListener('submit',async e=>{
    e.preventDefault();const f=e.target,b=f.querySelector('.btn'),err=$('#authErr');err.textContent='';b.disabled=true;
    try{const m=await fn(Object.fromEntries(new FormData(f)));if(m)err.textContent=m;else{f.reset();render()}}
    catch{err.textContent='Не удалось выполнить вход в этом браузере. Откройте сайт по адресу https://.'}
    finally{b.disabled=false}
  });
}
authForm('#regF',async d=>{
  const login=d.login.trim().toLowerCase(),all=users();
  if(!d.name.trim())return'Укажите имя.';
  if(d.pass!==d.pass2)return'Пароли не совпадают.';
  if(all.has(login))return'Такой логин уже занят.';
  const salt=random(16);
  all.set(login,{name:d.name.trim(),salt,hash:await hash(d.pass,salt),promo:'NT25-'+random(3).toUpperCase(),orders:[]});
  write('nt_users',[...all]);store.setItem('nt_session',login);
});
authForm('#loginF',async d=>{
  const login=d.login.trim().toLowerCase(),u=users().get(login);
  if(!u||await hash(d.pass,u.salt)!==u.hash)return'Неверный логин или пароль.';
  store.setItem('nt_session',login);
});
$('#logout').addEventListener('click',()=>{store.removeItem('nt_session');reqForm.elements.promo.value='';mode('login');render()});
$('#useCode').addEventListener('click',()=>{
  const u=current();reqForm.elements.promo.value=u.promo;reqForm.elements.type.value='Сборка ПК';
  if(!reqForm.elements.name.value)reqForm.elements.name.value=u.name;
  dlg.close();$('#request').scrollIntoView();
});

/* Заявки и статус */
const S=['Заявка принята','Диагностика','Согласование цены и срока','Сборка / ремонт','Проверка и тесты','Готово к выдаче'];
const stage=o=>S[Math.min(Math.floor((Date.now()-o.t)/60000),S.length-1)];
$$('[data-type]').forEach(a=>a.addEventListener('click',()=>{reqForm.elements.type.value=a.dataset.type}));
reqForm.addEventListener('submit',e=>{
  e.preventDefault();
  const d=Object.fromEntries(new FormData(reqForm)),msg=$('#msg'),u=current();d.promo=d.promo.trim().toUpperCase();
  if(d.promo){
    if(!u){msg.textContent='Чтобы применить промокод, войдите в аккаунт.';return}
    if(d.promo!==u.promo){msg.textContent='Промокод не найден. Проверьте его в личном кабинете.';return}
    if(d.type!=='Сборка ПК'){msg.textContent='Этот промокод действует только на сборку ПК.';return}
  }
  let n;do n='NT-'+Math.floor(1000+Math.random()*9000);while(store.getItem(n));
  write(n,{...d,status:0,t:Date.now()});
  if(u){const all=users(),login=store.getItem('nt_session');all.get(login).orders.unshift(n);write('nt_users',[...all])}
  msg.textContent=`Заявка ${n} принята (демо-режим).${d.promo?' Скидка 25% на сборку применена.':''} Сохраните номер: по нему можно проверить статус заказа на этой странице.`;
  reqForm.reset();
});
$('#chk').addEventListener('submit',e=>{
  e.preventDefault();const n=$('#num').value.trim().toUpperCase(),o=/^NT-\d{4}$/.test(n)?read(n,null):null;
  $('#st').textContent=o?`Статус заказа ${n}: ${stage(o)} (демо: этап меняется раз в минуту)`:'Заказ не найден. В демо-версии доступны только заявки, созданные в этом браузере.';
});

/* Кредитный калькулятор: сроки и ставки по образцу compshop.store/credit_calculator (24.12.2026) */
const INST=[[3,4],[4,5],[5,6],[6,6.5],[8,8.5],[9,9.5],[10,10],[12,12],[15,15],[18,18],[24,24],[30,30],[36,36]];
const CREDIT=[3,6,9,12,15,18,21,24],RATE=35,MAX=500000;
const num=v=>v.toLocaleString('ru-RU'),rub=v=>num(v)+' ₽';
let program='inst';
const sum=$('#sum'),term=$('#term'),amount=()=>Math.min(Number(sum.value.replace(/\D/g,''))||0,MAX);
function calc(){
  const a=amount(),inst=program==='inst',i=+term.value,m=inst?INST[i][0]:CREDIT[i];let pay,total;
  if(inst){total=Math.round(a*(1+INST[i][1]/100));pay=Math.round(total/m)}
  else{const r=RATE/1200,p=(1+r)**m;pay=Math.round(a*r*p/(p-1));total=pay*m}
  const pct=a?(total-a)/a*100:0;
  $('#termOut').textContent=m+' мес.';term.setAttribute('aria-valuetext',m+' мес.');
  $('#pay').textContent=rub(pay);$('#total').textContent=rub(total);
  $('#over').textContent=`${rub(total-a)} / ${pct.toLocaleString('ru-RU',{maximumFractionDigits:2})}%`;
  $('#rateL').textContent=inst?'Комиссия банка':'Кредитная ставка';$('#rate').textContent=inst?INST[i][1].toLocaleString('ru-RU')+'%':RATE+'% годовых';
  $('#tMin').textContent='3 мес.';$('#tMax').textContent=(inst?36:24)+' мес.';
}
sum.addEventListener('input',()=>{const a=amount();sum.value=a?num(a):'';calc()});
term.addEventListener('input',calc);
$$('[data-mode]').forEach(b=>b.addEventListener('click',()=>{
  program=b.dataset.mode;$$('[data-mode]').forEach(x=>x.setAttribute('aria-pressed',x===b));
  term.max=(program==='inst'?INST:CREDIT).length-1;term.value=0;calc();
}));
$('#calcReq').addEventListener('click',()=>{
  reqForm.elements.type.value='Сборка ПК';
  reqForm.elements.text.value=`${program==='inst'?'Рассрочка':'Кредит'}: ${rub(amount())} на ${$('#termOut').textContent}, платёж около ${$('#pay').textContent} в месяц.`;
});

$('#year').textContent=new Date().getFullYear();
calc();render();
