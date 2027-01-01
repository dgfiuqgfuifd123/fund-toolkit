// 全市场检索、基金详情、自选和申购记录。页面间只传递代码。
'use strict';
const el=id=>document.getElementById(id);
const ui=(tag,text='',cls='')=>{
  const n=document.createElement(tag);n.textContent=text;n.className=cls;return n;
};
const percent=x=>x==null?'':(x*100).toFixed(2)+'%';
const view=el('view');
let data,byCode,tracked,version=0;
function action(text,fn){
  const b=ui('button',text);
  b.onclick=()=>{try{fn()}catch(e){el('message').textContent=e.message}};
  return b;
}
function link(code){
  const a=ui('a',byCode.get(code)?.name||code);
  a.href='#fund/'+code;return a;
}
function status(code){
  const old=tracked.get(code);
  if(data.subscriptions&&!data.subscriptions[code])return '本期未返回申购状态及日限额';
  const [raw,limit]=data.subscriptions?.[code]||[old?.raw_status||old?.status,old?.daily_limit];
  const amount=limit==null?'未披露':Number(limit).toLocaleString('zh-CN')+' 元'+(limit>=1e10?'（源站大额标记）':'');
  return (raw||'暂无申购数据')+' · 日限额 '+amount;
}
function changeWatch(code,add){
  const codes=new Set(watchCodes());
  if(add&&!codes.has(code)&&codes.size>=WATCH_LIMIT){
    el('message').textContent='自选最多添加 100 只，请先移出一只再加入。';
    return;
  }
  el('message').textContent='';
  if(add)codes.add(code);else codes.delete(code);
  try{localStorage.setItem(watchKey,JSON.stringify([...codes]))}
  catch{throw Error('浏览器未允许保存自选，请检查站点存储权限。')}
}
function search(){
  const q=el('query').value.trim().toUpperCase(),kind=el('kind').value;
  const list=data.funds.filter(f=>(!kind||f.type===kind)&&(f.code.includes(q)||f.name.toUpperCase().includes(q)));
  view.replaceChildren(ui('p',list.length.toLocaleString()+' 只基金'+(list.length>80?' · 显示前 80 只，请输入关键词缩小范围':'')));
  for(const f of list.slice(0,80)){
    const a=link(f.code);a.className='fundRow';
    a.append(ui('small',f.code+' · '+f.type));view.append(a);
  }
}
function limits(){
  view.append(ui('h1','申购限额监控'),ui('p','监控列表内状态或限额有变化时标红。点击名称可查看基金详情。'));
  if(!tracked.size)view.append(ui('p','尚无监控记录'));
  for(const [code,r] of tracked){
    const row=ui('article');row.append(link(code),ui('small',' · '+code));
    row.append(ui('p',status(code),r.changed?'changed':''),ui('small','监控时间 '+r.observed));
    view.append(row);
  }
}
function draw(canvas,p,code,ds){
  const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
  ctx.clearRect(0,0,w,h);
  if(ds.length<2)return;
  const values=Engine.single(p,code,ds).map(x=>x/100000-1);
  const lo=Math.min(...values),hi=Math.max(...values),pad=(hi-lo)*.1||.01;
  const x=i=>124+(w-158)*i/(ds.length-1),y=v=>26+(h-92)*(hi+pad-v)/(hi-lo+2*pad);
  ctx.font='26px sans-serif';ctx.fillStyle='#b5cbdc';
  for(let i=0;i<=4;i++){
    const v=lo-pad+i*(hi-lo+2*pad)/4;
    ctx.strokeStyle='#25394a';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(124,y(v));ctx.lineTo(w-34,y(v));ctx.stroke();
    ctx.fillText(percent(v),10,y(v)+8,106);
  }
  ctx.fillText(ds[0],124,h-16);ctx.fillText(ds.at(-1),w-184,h-16);
  ctx.beginPath();values.forEach((v,i)=>i?ctx.lineTo(x(i),y(v)):ctx.moveTo(x(i),y(v)));
  ctx.strokeStyle='#68e3be';ctx.lineWidth=4;ctx.stroke();
}
async function detail(code){
  const f=byCode.get(code);
  if(!f){view.append(ui('p','目录未收录该基金'));return}
  const card=ui('article'),head=ui('div','','pair');
  const toggle=action('',()=>{changeWatch(code,!watchCodes().includes(code));refresh()});
  function refresh(){toggle.textContent=watchCodes().includes(code)?'移出自选':'加入自选'}
  refresh();head.append(ui('h2',f.name),toggle);
  const subs=ui('p',status(code),tracked.get(code)?.changed?'changed':'');
  const latest=ui('div','正在读取历史净值…','latest');
  card.append(head,ui('p',code+' · '+f.type+' · 成立日 '+(f.inception||'未核实')),latest,subs,
    ui('small','申购快照 '+(data.subscription_time||tracked.get(code)?.observed||'暂无')+' · 大额数值按来源原样显示'));
  view.append(card);
  try{
    const rows=await getNav(data,code),last=rows.at(-1);
    latest.replaceChildren(ui('small','单位净值 · '+last[0]),ui('b',String(last[1])));
    const p=Engine.prepare(data,[code],true),ds=p.common;
    const canvas=ui('canvas'),tabs=ui('div','','periods'),caption=ui('p');
    canvas.width=900;canvas.height=420;canvas.setAttribute('aria-label','累计净值增长率走势');
    const periods=[['近1月',1],['近3月',3],['近6月',6],['近1年',12],['近3年',36],['成立以来',0]];
    function show(months){
      const start=months?Engine.shift(ds.at(-1),-months):ds[0];
      const dates=ds.filter(d=>d>=start);
      for(const button of tabs.children)button.setAttribute('aria-pressed',String(+button.value===months));
      draw(canvas,p,code,dates);
      const m=dates.length>=2?Engine.metrics(dates,Engine.single(p,code,dates)):null;
      caption.textContent=m?dates[0]+' 至 '+dates.at(-1)+' · 实际区间增长 '+percent(m.total)+
        (ds[0]>start?'（历史不足，仅示可用区间）':!months&&ds[0]!==f.inception?'（首条净值起）':''):'所选区间可用净值不足';
      canvas.hidden=!m;
    }
    for(const [name,n] of periods){const b=action(name,()=>show(n));b.value=n;tabs.append(b)}
    card.append(ui('h3','净值增长趋势'),tabs,canvas,caption);
    show(12);
    const t=ui('table','','periodTable'),header=ui('tr');
    for(const text of ['区间','年化收益','最大回撤'])header.append(ui('th',text));
    t.append(header);
    for(const y of Engine.horizons){
      const m=Engine.fundPeriod(p,code,y),tr=ui('tr'),label=ui('td','近 '+y+' 年');
      if(!m)label.append(ui('small','历史不足 · '+(f.inception?'成立 '+f.inception:'成立日未核实，首条净值 '+ds[0])));
      tr.append(label,ui('td',percent(m?.annual)),ui('td',percent(m?.dd)));t.append(tr);
    }
    card.append(ui('h3','收益与回撤'),t,ui('p','按份额原币种净值计算，分红折算按披露增长率衔接。历史表现不代表未来。'));
  }catch(e){card.append(ui('p',e.message,'changed'),action('重新加载',route));if(!latest.querySelector('b'))latest.textContent='净值暂不可用'}
}
async function watch(token){
  const codes=watchCodes(),selected=new Set();
  const submit=action('等权生成篮子并回测',()=>{
    if(!selected.size||selectionHint(selected.size)){update();return}
    sessionStorage.setItem(draftKey,JSON.stringify([...selected]));
    location.href='compare.html#from-watch';
  });
  const head=ui('div','','watchHead'),bar=ui('div','','pair'),counts=ui('p'),hint=ui('p','','changed');
  hint.setAttribute('role','status');
  function update(){
    hint.textContent=selectionHint(selected.size);
    submit.disabled=!selected.size||!!hint.textContent;
    counts.textContent='自选 '+watchCodes().length+' / '+WATCH_LIMIT+' 只 · 已选 '+selected.size+' 只 · 仅本机保存';
  }
  bar.append(ui('h1','我的自选'),submit);head.append(bar,counts,hint);view.append(head);update();
  if(!codes.length){const a=ui('a','搜索基金并加入自选 →');a.href='#search';view.append(a);return}
  const queue=[];
  for(const code of codes){
    const row=ui('article'),title=ui('div','','watchRow'),check=ui('input'),detail=link(code);
    check.type='checkbox';check.setAttribute('aria-label','选择 '+code);
    check.onchange=()=>{
      if(check.checked)selected.add(code);else selected.delete(code);
      update();
    };
    detail.append(ui('small',code));
    title.append(check,detail,action('删除',()=>{
      changeWatch(code,false);selected.delete(code);update();row.remove();
      if(!watchCodes().length)route();
    }));
    const price=ui('p','净值读取中…');
    row.append(title,price,ui('p',status(code)));view.append(row);
    queue.push(async()=>{
      if(!row.isConnected)return;
      try{
        const points=await getNav(data,code),last=points.at(-1);
        const m=Engine.fundPeriod(Engine.prepare(data,[code],true),code,1);
        price.textContent='净值 '+last[1]+'（'+last[0]+'） · 近 1 年涨幅 '+(m?percent(m.total):'历史不足');
      }catch(e){price.textContent=e.message;price.className='changed'}
    });
  }
  async function worker(){while(token===version&&queue.length)await queue.shift()()}
  await Promise.all([worker(),worker(),worker()]);
}
function route(){
  const key=location.hash.slice(1)||document.body.dataset.home;
  version++;view.replaceChildren();el('message').textContent='';el('finder').hidden=key!=='search';
  for(const a of document.querySelectorAll('nav a'))a.classList.toggle('active',a.hash==='#'+key);
  if(key==='watch')watch(version);
  else if(key==='limits')limits();
  else if(key.startsWith('fund/'))detail(key.slice(5));
  else search();
  window.scrollTo(0,0);
}
async function init(){
  const r=await fetch(marketPath(),{cache:'no-cache'});
  if(!r.ok)throw Error('行情快照读取失败，请稍后刷新');
  data=await r.json();
  if(location.hostname==='127.0.0.1'){
    const local=await fetch('/api/monitor');
    if(local.ok)data.purchase=(await local.json()).purchase;
  }
  byCode=new Map(data.funds.map(f=>[f.code,f]));
  tracked=new Map((data.purchase||[]).map(r=>[r.code,r]));
  el('stamp').textContent='目录更新 '+data.generated.slice(0,10);
  for(const kind of [...new Set(data.funds.map(f=>f.type).filter(Boolean))].sort())el('kind').add(new Option(kind,kind));
  el('query').oninput=el('kind').onchange=search;
  window.addEventListener('hashchange',route);
  window.addEventListener('pageshow',e=>{if(e.persisted)route()});
  route();
}
init().catch(e=>{el('stamp').textContent='加载失败';el('message').textContent=e.message});
