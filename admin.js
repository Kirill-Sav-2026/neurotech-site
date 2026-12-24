/* Анализ конкурентов: данные приходят из таблицы только по запросу админа, расчёт идёт здесь */
const TYPES=[
  {t:'Диагностика',col:'Диагностика ПК, ₽',our:'Диагностика'},
  {t:'Чистка',col:'Чистка ПК, ₽',our:'Чистка, профилактика, оптимизация'},
  {t:'Windows',col:'Установка Windows, ₽',our:'Установка и настройка ПО'},
  {t:'Сборка',col:'Сборка ПК, ₽',our:'Сборка ПК'}
];
let report=null;
const byId=i=>document.getElementById(i);
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e};
const money=v=>Math.round(v).toLocaleString('ru-RU')+'\u00a0₽';
const isNum=v=>typeof v==='number'&&isFinite(v);
function quantile(a,q){const p=(a.length-1)*q,i=Math.floor(p);return a[i]+((a[i+1]??a[i])-a[i])*(p-i)}
function link(url,text){
  if(!/^https:\/\//.test(url))return document.createTextNode(text);
  const a=el('a',text);a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;
}
function clearDesk(){report=null;byId('outA').hidden=true;byId('csvA').hidden=true}

function analyse(d){
  const kinds=TYPES.map(k=>{
    const list=d.competitors.filter(c=>isNum(c[k.col])).map(c=>({name:c['Название'],v:c[k.col]})).sort((a,b)=>a.v-b.v),v=list.map(x=>x.v);
    const our=d.prices.find(p=>p['Услуга']===k.our),price=our&&isNum(our['Цена, ₽'])?our['Цена, ₽']:null;
    return{...k,list,n:v.length,min:v[0],max:v[v.length-1],med:v.length?quantile(v,.5):null,q3:v.length?quantile(v,.75):null,price,from:our?.['Формат цены']==='От'};
  });
  return{...d,kinds,at:new Date()};
}
function versus(k){
  if(k.price===null)return'наша цена не задана';
  if(!k.med)return'сравнить не с чем';
  const p=Math.round((k.price/k.med-1)*100);
  return p?`на ${Math.abs(p)}% ${p>0?'выше':'ниже'} медианы`:'на уровне медианы';
}
const ours=k=>(k.from?'от ':'')+money(k.price);

function findings(r){
  const out=[],next=[],[diag,,,build]=r.kinds;
  for(const k of r.kinds)if(k.price!==null&&k.med)out.push(`${k.t}: у нас ${ours(k)}, это ${versus(k)} (${money(k.med)}).`);
  if(diag.n){const z=diag.list.filter(x=>x.v===0).length;out.push(`Бесплатную диагностику заявляют ${z} из ${diag.n} сервисов с указанной ценой.`)}
  const g=r.competitors.filter(c=>c['Гарантия']).length;
  out.push(`Срок гарантии указан у ${g} из ${r.competitors.length} сервисов.`);
  for(const k of r.kinds){
    if(k.price===null&&k.n)next.push(`Экономист: назначить цену «${k.our}». Ориентир без демпинга: ${money(k.med)}–${money(k.q3)}, от медианы до верхней четверти рынка.`);
    else if(k.med&&k.price>k.q3)next.push(`Экономист: проверить цену «${k.our}». Она выше, чем у трёх четвертей рынка. Нужно снизить её или показать клиенту, что входит в работу.`);
  }
  if(build.price===null&&build.med)next.push('Проектировщик: после утверждения цены заменить в калькуляторе сумму за сборку, сейчас это пример 10 000 ₽.');
  if(diag.price)next.push('Маркетолог: рядом с ценой диагностики писать, что она входит в стоимость ремонта.');
  next.push('Аналитик: перед защитой перепроверить цены по ссылкам и обновить дату на листе «Конкуренты».');
  return{out,next};
}

function bars(i){
  const k=report.kinds[i],box=byId('barsA');
  [...byId('segA').children].forEach((b,j)=>b.setAttribute('aria-pressed',i===j));
  const rows=[...k.list];if(k.price!==null)rows.push({name:'NeuroTech',v:k.price,our:true});
  rows.sort((a,b)=>a.v-b.v);const top=Math.max(...rows.map(x=>x.v),1);
  box.replaceChildren(...rows.map(x=>{
    const r=el('div',undefined,'bar'+(x.our?' our':'')),t=el('i'),f=el('b');f.style.width=x.v/top*100+'%';t.append(f);
    r.append(el('span',x.name),t,el('em',x.v?money(x.v):'бесплатно'));return r;
  }));
  if(!rows.length)box.append(el('p','Цен пока нет.','note'));
  byId('noteA').textContent=`Большинство цен указаны «от», итог зависит от работы. Без цены на эту услугу: ${report.competitors.length-k.n} из ${report.competitors.length}.`+(k.t==='Чистка'||k.t==='Windows'?` Наша услуга «${k.our}» может включать больше работ.`:'')+(k.price===null?' Наша цена ещё не задана.':'');
}
const COLS=['Тип','Диагностика ПК, ₽','Условие диагностики','Чистка ПК, ₽','Установка Windows, ₽','Сборка ПК, ₽','Гарантия','Выезд','Рейтинг','Адрес','Комментарий'];
function render(r){
  byId('kpiA').replaceChildren(...r.kinds.map(k=>{
    const c=el('div',undefined,'kpi');
    c.append(el('p',k.t),el('strong',k.med===null?'нет данных':money(k.med)),el('p',k.n?`медиана по ${k.n} сервисам, разброс ${money(k.min)} – ${money(k.max)}`:'',"note"),el('p',k.price===null?'Наша цена не задана':`Мы: ${ours(k)}, ${versus(k)}`,'mine'));return c;
  }));
  byId('segA').replaceChildren(...r.kinds.map((k,i)=>{const b=el('button',k.t);b.type='button';b.addEventListener('click',()=>bars(i));return b}));
  bars(0);
  const f=findings(r),li=a=>a.map(t=>el('li',t));
  byId('findA').replaceChildren(...li(f.out));byId('nextA').replaceChildren(...li(f.next));
  const dates=[...new Set(r.competitors.map(c=>String(c['Дата проверки'])))];
  byId('dateA').textContent=`${r.competitors.length} сервисов. Цены проверены по их сайтам: ${dates.join(', ')}. Прочерк означает, что на странице этого нет.`;
  const h=el('tr');['Сервис',...COLS,'Источник'].forEach(t=>{const x=el('th',t);x.scope='col';h.append(x)});
  byId('tabA').previousElementSibling.replaceChildren(h);
  byId('tabA').replaceChildren(...r.competitors.map(c=>{
    const tr=el('tr'),th=el('th',c['Название']);th.scope='row';tr.append(th);
    for(const k of COLS){
      const v=c[k],td=el('td',v===''||v===undefined?'—':isNum(v)&&k.includes('₽')?(v?money(v):'бесплатно'):String(v));
      if(k==='Рейтинг'&&v!==''&&c['Ссылка на рейтинг'])td.replaceChildren(link(String(c['Ссылка на рейтинг']),String(v)));tr.append(td);
    }
    const td=el('td');String(c['Источник']).split(/\s+/).forEach((u,i)=>{if(i)td.append(', ');td.append(link(u,i?'ещё':'прайс'))});tr.append(td);return tr;
  }));
  byId('mktA').replaceChildren(...r.market.map(m=>{
    const c=el('div',undefined,'kpi'),p=el('p',undefined,'note');p.append(link(String(m['Источник']),String(m['Название источника'])),', '+m['Дата']);
    c.append(el('p',m['Показатель']),el('strong',isNum(m['Значение'])?m['Значение'].toLocaleString('ru-RU'):String(m['Значение'])),p);return c;
  }));
}
byId('runA').addEventListener('click',()=>{
  const st=byId('stA');
  busy(byId('runA'),st,async()=>{
    st.textContent='Загружаю данные из таблицы и считаю…';
    const d=await api('analytics');
    if(!d.competitors.length)throw new ApiError('Лист «Конкуренты» пуст. Добавьте данные и запустите анализ ещё раз.');
    const r=analyse(d);if(!user?.admin)return;
    report=r;render(r);byId('outA').hidden=false;byId('csvA').hidden=false;
    st.textContent=`Готово: ${r.competitors.length} сервисов, расчёт выполнен ${r.at.toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'})}.`;
  });
});
byId('csvA').addEventListener('click',()=>{
  const head=Object.keys(report.competitors[0]);
  const cell=v=>{let s=String(v??'');if(!isNum(v)&&/^[=+\-@]/.test(s))s="'"+s;return'"'+s.replace(/"/g,'""')+'"'};
  const a=el('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+[head,...report.competitors.map(c=>head.map(h=>c[h]))].map(r=>r.map(cell).join(';')).join('\r\n')],{type:'text/csv'}));
  a.download='NeuroTech_competitors.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
});
