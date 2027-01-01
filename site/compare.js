// 读取静态数据，在浏览器内管理篮子、计算、作图并导出。
'use strict';
const $=id=>document.getElementById(id);
const node=(tag,txt='')=>{const n=document.createElement(tag);n.textContent=txt;return n};
const btn=(txt,fn)=>{const n=node('button',txt);n.onclick=()=>guard(fn);return n};
const pct=x=>x==null?'':(x*100).toFixed(2)+'%';
const decimal=x=>x==null?'':x.toFixed(2);
const money=x=>x.toLocaleString('zh-CN',{maximumFractionDigits:0});
const storageKey='fund-toolkit.baskets.v2';
const hiddenKey='fund-toolkit.hidden-templates.v1';
const plotColors=['#6de3c0','#91b5ff','#ffca76','#cb9dfa','#f68f99'];
const sample={'017641':100/3,'161130':100/3,'000216':100/3};
let data, presets, funds, basket={}, saved={}, hidden=[], csv=[], memoryOnly=false, renderView=()=>{}, methodName='', fundPage=0, runId=0;
const selected=new Set();
const pickKey=(type,name)=>JSON.stringify([type,name]);
const templates=()=>({...presets,'验收 · 三只等权':sample});
function updateSelection(){
  $('compareSelected').disabled=selected.size<2;
  $('compareSelected').textContent='同窗口比较（'+selected.size+' / 5）';
}
function pickBox(type,name){
  const key=pickKey(type,name),label=node('label'),input=node('input');
  label.className='pick';input.type='checkbox';input.checked=selected.has(key);
  input.setAttribute('aria-label','勾选比较 '+name);
  input.onchange=()=>{
    if(input.checked){
      if(selected.size>=5){input.checked=false;$('notice').textContent='最多同时比较 5 个组合。';return}
      selected.add(key);
    }else selected.delete(key);
    $('notice').textContent='';updateSelection();
  };
  label.append(input);return label;
}
function selectedSets(){
  if(selected.size<2||selected.size>5)throw Error('请勾选 2 至 5 个组合');
  const entries=[];
  for(const key of selected){
    const [type,name]=JSON.parse(key),source=type==='saved'?saved:templates();
    if(!Object.hasOwn(source,name))throw Error('组合已不存在，请重新选择');
    let label=name;
    if(entries.some(([n])=>n===label))label+='（'+(type==='saved'?'自建':'模板')+'）';
    while(entries.some(([n])=>n===label))label+='·';
    entries.push([label,source[name]]);
  }
  return Object.fromEntries(entries);
}
function guard(fn){
  $('notice').textContent=''; $('command').textContent='';
  try{const result=fn();if(result?.catch)result.catch(e=>{$('notice').textContent=e.message})}catch(e){$('notice').textContent=e.message}
}
function invalidate(){
  runId++;
  $('output').hidden=true;$('empty').hidden=false;$('notice').textContent='';$('command').textContent='';
  const t=Object.values(basket).reduce((s,v)=>s+v,0);
  $('sum').textContent='合计 '+Number(t.toFixed(6))+'%';
  $('sum').style.color=Math.abs(t-100)<1e-8?'var(--mint)':'#ffcc86';
}
function markEdited(){
  if ($('name').value==='验收 · 三只等权'||Object.hasOwn(presets,$('name').value)) $('name').value='';
}
function render(){
  invalidate();
  const list=$('members');list.replaceChildren();
  $('count').textContent=Object.keys(basket).length+' / 15';
  for (const [c,w] of Object.entries(basket)){
    const f=funds.get(c), row=node('div'),label=node('span',f?.name||c);
    label.append(node('br'),node('small',c+' · '+(data.nav[c]?.length?'已缓存':'待补行情')));
    row.className='member';
    const input=node('input');input.type='number';input.step='any';input.min=0;input.max=100;
    input.value=Number(w.toFixed(6));input.setAttribute('aria-label',c+' 百分比权重');
    input.oninput=()=>{markEdited();basket[c]=Number(input.value);invalidate()};
    const remove=btn('×',()=>{markEdited();delete basket[c];render()});remove.setAttribute('aria-label','移除 '+c);
    row.append(label,input,'% ',remove);list.append(row);
  }
}
function equal(){
  const codes=Object.keys(basket);
  for (const c of codes) basket[c]=100/codes.length;
  render();
}
function search(){
  const q=$('q').value.trim().toUpperCase(),type=$('kind').value;
  const hits=$('hits');hits.replaceChildren();
  if(!q&&!type)return;
  const matches=data.funds.filter(f=>(!type||type===f.type||(type==='QDII'&&overseas(f))) &&
    (f.code.includes(q)||f.name.toUpperCase().includes(q)));
  hits.append(node('small',matches.length+' 条匹配 · 最多显示前 60 条'));
  for (const f of matches.slice(0,60)) hits.append(btn(f.code+' '+f.name,()=>{
    if(Object.hasOwn(basket,f.code))throw Error('已在篮子中');
    if(Object.keys(basket).length>=15)throw Error('每个篮子最多 15 只');
    markEdited();basket[f.code]=Object.keys(basket).length?0:100;
    $('q').value='';$('kind').value='';hits.replaceChildren();render();
  }));
}
function listSaved(){
  const box=$('savedButtons');box.replaceChildren();
  for(const [name,b] of Object.entries(saved)){
    const row=node('div');row.className='templateRow';
    row.append(pickBox('saved',name),btn(name,()=>{load(b,name);return run()}),btn('删除',()=>{
      if(!confirm('删除此浏览器中的篮子「'+name+'」？'))return;
      const next={...saved};delete next[name];
      try{localStorage.setItem(storageKey,JSON.stringify(next))}catch{throw Error('无法更新浏览器存储')}
      selected.delete(pickKey('saved',name));saved=next;listSaved();updateSelection();$('notice').textContent='篮子已删除。';
    }));
    box.append(row);
  }
}
function load(b,name){
  Engine.weights(b);basket={...b};$('name').value=name;render();
  $('q').value='';$('kind').value='';search();
}
function overseas(f){return /QDII|海外|国际龙头|日经|DAX/i.test(f.name+f.type)}
function parseRemoteNav(code,message){
  if(message.code!==code || !Array.isArray(message.rows))throw Error(code+' 响应代码或净值格式异常');
  const rows=[];let prev='';
  for(const r of message.rows){
    const d=new Date(Number(r.x)+8*3600000).toISOString().slice(0,10),v=Number(r.y);
    if(!Number.isFinite(v)||v<=0||d<=prev)throw Error(code+' 净值或日期异常');
    const row=[d,v];
    if(r.unitMoney){
      if(r.equityReturn==null||r.equityReturn==='')throw Error(code+' 除息涨幅缺失');
      const g=Number(r.equityReturn);
      if(!Number.isFinite(g)||g<=-100)throw Error(code+' 除息涨幅异常');
      row.push(g);
    }
    rows.push(row);prev=d;
  }
  if(rows.length<2)throw Error(code+' 净值历史不足');
  return rows;
}
function loadRemoteNav(code){
  // 外部行情脚本仅在无同源权限的沙箱内运行，主页面只接收校验后的净值。
  if(!/^\d{6}$/.test(code))return Promise.reject(Error('基金代码无效'));
  return new Promise((resolve,reject)=>{
    const frame=document.createElement('iframe');frame.hidden=true;frame.sandbox='allow-scripts';
    const finish=(err,rows)=>{
      clearTimeout(timer);window.removeEventListener('message',receive);frame.remove();
      if(err)reject(err);else resolve(rows);
    };
    const receive=e=>{
      if(e.source!==frame.contentWindow||e.data?.type!=='fund-toolkit-nav')return;
      try{finish(null,parseRemoteNav(code,e.data))}catch(err){finish(err)}
    };
    const timer=setTimeout(()=>finish(Error(code+' 东方财富历史接口超时')),35000);
    window.addEventListener('message',receive);
    const close='</scr'+'ipt>';
    frame.srcdoc='<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src https://fund.eastmoney.com \'unsafe-inline\'">'+
      '<script src="https://fund.eastmoney.com/pingzhongdata/'+code+'.js">'+close+
      '<script>parent.postMessage({type:"fund-toolkit-nav",code:typeof fS_code==="undefined"?null:fS_code,rows:typeof Data_netWorthTrend==="undefined"?null:Data_netWorthTrend},"*")'+close;
    document.body.append(frame);
  });
}
async function navCache(code,rows){
  // 缓存仅含公开净值和代码，存于当前浏览器的 IndexedDB。
  if(!globalThis.indexedDB)return null;
  return new Promise(resolve=>{
    const req=indexedDB.open('fund-toolkit-nav',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('nav');
    req.onerror=()=>resolve(null);req.onblocked=()=>resolve(null);
    req.onsuccess=()=>{
      const db=req.result,tx=db.transaction('nav',rows?'readwrite':'readonly');
      const op=rows?tx.objectStore('nav').put({rows,at:Date.now()},code):tx.objectStore('nav').get(code);
      op.onsuccess=()=>resolve(rows?null:op.result||null);
      op.onerror=()=>resolve(null);tx.oncomplete=()=>db.close();tx.onerror=()=>{db.close();resolve(null)};
    };
  });
}
async function ensureNav(codes){
  const missing=codes.filter(c=>!data.nav[c]?.length);
  for(let i=0;i<missing.length;i++){
    const c=missing[i];$('notice').textContent='正在加载 '+c+' 历史净值（'+(i+1)+' / '+missing.length+'）…';
    const cached=await navCache(c);
    let rows=cached&&Date.now()-cached.at<86400000?cached.rows:null;
    if(!rows){rows=await loadRemoteNav(c);await navCache(c,rows)}
    data.nav[c]=rows;
  }
}
function renderTemplates(){
  const box=$('presets');box.replaceChildren();
  for(const [name,set] of Object.entries(templates())){
    if(hidden.includes(name))continue;
    const row=node('div');row.className='templateRow';
    row.append(pickBox('template',name),btn(name,()=>{load(set,name);return run()}),btn('隐藏',()=>{
      selected.delete(pickKey('template',name));hidden.push(name);persistHidden();renderTemplates();updateSelection();
    }));
    box.append(row);
  }
  $('restoreTemplates').hidden=!hidden.length;
}
function persistHidden(){
  try{localStorage.setItem(hiddenKey,JSON.stringify(hidden))}
  catch{$('notice').textContent='浏览器禁止本地存储，隐藏设置仅在本页有效。'}
}
function setup(){
  funds=new Map(data.funds.map(f=>[f.code,f]));
  $('stamp').textContent=funds.size.toLocaleString()+' 只基金 · '+Object.keys(data.nav).length+' 只已备行情 · '+data.generated.slice(0,10);
  $('kind').replaceChildren(new Option('全部类型',''));
  for (const t of new Set(['QDII',...data.funds.map(f=>f.type).filter(Boolean).sort()])) $('kind').add(new Option(t,t));
  renderTemplates();
  listSaved();updateSelection();
}
function table(where,title,head,rows,record=true){
  const box=node('div'), t=node('table');box.className='scroll';
  for(const [i,row] of [head,...rows].entries()){
    const line=node('tr');
    for (const val of row)line.append(node(i?'td':'th',val??''));
    t.append(line);
  }
  box.append(t);where.append(node('h3',title),box);
  if(record)csv.push([title],head,...rows,[]);
}
const header=['标的','年化','最大回撤','回撤峰值日','回撤谷值日','波动率','夏普','最差单年','终值（元）','累计收益','起始','截止','观测数'];
function summary(name,m){
  return m?[name,pct(m.annual),pct(m.dd),m.ddStart,m.ddEnd,pct(m.vol),decimal(m.sharpe),m.worstYear?m.worstYear+' '+pct(m.worst):'',decimal(m.final),pct(m.total),m.start,m.end,m.count]:[name,...Array(header.length-1).fill('')];
}
function fairCards(where,rows){
  // 主视图展示三项指标，完整指标继续写入 CSV。
  where.append(node('h3','共同窗口 · 同期比较'));
  csv.push(['共同窗口 · 同期比较'],['区间',...header],...rows,[]);
  for(const period of [...new Set(rows.map(r=>r[0]))]){
    const group=node('section');group.className='fairGroup';
    group.append(node('h4',period));
    for(const [,name,annual,dd,peak,trough,vol,sharpe,worst,final,total,start,end,count] of rows.filter(r=>r[0]===period)){
      const card=node('div');card.className='fairCard';card.append(node('strong',name));
      const main=node('div');main.className='fairMetrics';
      for(const [label,value] of [['年化收益',annual],['最大回撤',dd],['10万元终值',final]]){
        const item=node('div');item.append(node('small',label),node('b',value||'—'));main.append(item);
      }
      const details=node('details');details.append(node('summary','展开详情'));
      const extra=node('div');extra.className='fairExtra';
      for(const [label,value] of [['波动率',vol],['夏普',sharpe],['回撤峰值日',peak],['回撤谷值日',trough],
          ['最差单年',worst],['累计收益',total],['起始',start],['截止',end],['观测数',count]]){
        const item=node('div');item.append(node('small',label),node('span',value??'—'));extra.append(item);
      }
      details.append(extra);card.append(main,details);group.append(card);
    }
    where.append(group);
  }
}
function periodRows(common,calculate,inception){
  return [0,1,2,3,5].map(years=>{
    const ds=Engine.windowDates(common,years);
    return {label:years?'近 '+years+' 年':'全共同区间',m:ds.length>=2?calculate(ds):null,inception};
  });
}
function metricCard(title,m,extra=[],periods=null){
  const card=node('div');card.className='fairCard';card.append(node('strong',title));
  if(periods){
    const t=node('table');t.className='periodTable';
    const head=node('tr');for(const label of ['区间','年化收益','最大回撤'])head.append(node('th',label));t.append(head);
    for(const row of periods){
      const tr=node('tr'),label=node('td',row.label);
      if(!row.m)label.append(node('small','共同历史不足 · '+row.inception));
      tr.append(label,node('td',row.m?pct(row.m.annual):''),node('td',row.m?pct(row.m.dd):''));t.append(tr);
    }
    card.append(t,node('p','全共同区间 · 10万元终值 '+(m?money(m.final)+' 元':'—')));
  }else{
    const main=node('div');main.className='fairMetrics';
    for(const [label,value] of [['年化收益',m?pct(m.annual):''],['最大回撤',m?pct(m.dd):''],['10万元终值',m?money(m.final):'']]){
      const item=node('div');item.append(node('small',label),node('b',value||'—'));main.append(item);
    }
    card.append(main);
  }
  const details=node('details');details.append(node('summary','展开详情'));
  const box=node('div');box.className='fairExtra';
  for(const [label,value] of [...(m?[['波动率',pct(m.vol)],['夏普',decimal(m.sharpe)],['回撤峰值日',m.ddStart],
    ['回撤谷值日',m.ddEnd],['最差单年',m.worstYear?m.worstYear+' '+pct(m.worst):'—'],
    ['累计收益',pct(m.total)],['起始',m.start],['截止',m.end]]:[]),...extra]){
    const item=node('div');item.append(node('small',label),node('span',value||'—'));box.append(item);
  }
  details.append(box);card.append(details);return card;
}
function viewResults(p,sets,codes){
  const years=Number($('period').value), ds=Engine.windowDates(p.common,years);
  const combos=$('comboCards'), singles=$('fundCards'), methods=$('methodCards');
  combos.replaceChildren();singles.replaceChildren();methods.replaceChildren();$('plotLegend').replaceChildren();
  $('plot').hidden=!ds.length;
  $('range').textContent='全共同区间 '+p.common[0]+' 至 '+p.common.at(-1)+' · 最晚成立 / 首条净值日 '+p.start+
    (years&&ds.length?' · 所选区间 '+ds[0]+' 至 '+ds.at(-1):'');
  const lines=[];
  for(const [name,b] of Object.entries(sets)){
    const full=Engine.simulate(p,b,p.common);
    const rows=periodRows(p.common,win=>Engine.simulate(p,b,win), '最晚成立 / 首条净值 '+p.start);
    combos.append(metricCard(name,full,[],rows));
    if(ds.length)lines.push([name,Engine.simulate(p,b,ds).values]);
  }
  for(const [i,[name]] of lines.entries()){
    const item=node('span'),swatch=node('i');swatch.style.background=plotColors[i];
    item.append(swatch,node('span',name));$('plotLegend').append(item);
  }
  if(ds.length)plot(ds,lines);
  else combos.append(node('p','共同净值历史不足所选曲线年限。'));
  const pageSize=4, pages=Math.ceil(codes.length/pageSize);
  fundPage=Math.min(fundPage,pages-1);
  if(pages>1){
    const controls=node('div');controls.className='pair';
    const prev=btn('上一页',()=>{fundPage--;renderView()});
    const next=btn('下一页',()=>{fundPage++;renderView()});
    prev.disabled=fundPage===0;next.disabled=fundPage===pages-1;
    controls.append(prev,node('span',(fundPage+1)+' / '+pages),next);singles.append(controls);
  }
  for(const c of codes.slice(fundPage*pageSize,(fundPage+1)*pageSize)){
    const f=p.info[c],m=Engine.metrics(p.common,Engine.single(p,c,p.common));
    const ownDates=Engine.windowDates(p.dates[c],0);
    const own=ownDates.length?Engine.metrics(ownDates,Engine.single(p,c,ownDates)):null;
    const extra=[['成立日',f.inception||'未核实'],
      ['各自首条净值以来年化',own?pct(own.annual):'—'],
      ['币种口径',overseas(f)?'人民币净值含汇率影响':'人民币净值']];
    if(/ETF/i.test(f.name)&&!f.name.includes('联接')){
      const e=Engine.etf(data,p,c,p.common);
      extra.push(['价格收益',e?pct(e.price):'暂无同日价格'],['净值收益',e?pct(e.unit):'—'],
        ['收益差',e?pct(e.gap):'—'],['期初 / 期末溢价',e?pct(e.open)+' / '+pct(e.close):'—']);
    }
    const rows=periodRows(p.common,win=>Engine.metrics(win,Engine.single(p,c,win)),
      f.inception?'成立 '+f.inception:'首条净值 '+p.dates[c][0]);
    singles.append(metricCard(c+' '+f.name,m,extra,rows));
  }
  if(!ds.length){methods.append(node('p','共同净值历史不足所选年限。'));return}
  const names=Object.keys(sets);
  if(!names.includes(methodName))methodName=names[0];
  if(names.length>1){
    const select=node('select');select.className='methodSelect';select.setAttribute('aria-label','选择比较的组合');
    for(const n of names)select.add(new Option(n,n));
    select.value=methodName;select.onchange=()=>{methodName=select.value;renderView()};methods.append(select);
  }
  const b=sets[methodName];
  for(const staged of [false,true])for(const annual of [false,true]){
    const m=Engine.simulate(p,b,ds,annual,staged);
    methods.append(metricCard((staged?'12个月定投':'一次投入')+' · '+(annual?'每年再平衡':'不再平衡'),m));
  }
}
function plot(ds,lines){
  const canvas=$('plot'), ctx=canvas.getContext('2d'),w=canvas.width;
  const top=85+lines.length*32,bottom=680;
  let min=1,max=1;
  for(const [,v] of lines)for(const x of v){min=Math.min(min,x/1e5);max=Math.max(max,x/1e5)}
  const pad=Math.max(.01,(max-min)*.08);min-=pad;max+=pad;
  const x=i=>100+i/(ds.length-1)*(w-150),y=v=>bottom-(v-min)/(max-min)*(bottom-top);
  ctx.fillStyle='#0c1722';ctx.fillRect(0,0,w,800);
  ctx.font='bold 30px sans-serif';ctx.fillStyle='#ecf3ff';
  ctx.fillText($('title').textContent+'  ·  一次投入，不再平衡',38,48,1400);
  ctx.font='24px sans-serif';
  for(let i=0;i<=5;i++){
    const n=min+(max-min)*i/5;
    ctx.fillStyle='#acbdcf';ctx.fillText(n.toFixed(2),20,y(n)+8);
    ctx.fillStyle='#273847';ctx.fillRect(100,y(n),w-150,2);
    const k=Math.round((ds.length-1)*i/5);
    ctx.fillStyle='#acbdcf';ctx.fillText(ds[k],x(k)-Math.min(103,30+i*15),729);
  }
  lines.forEach(([name,v],i)=>{
    ctx.fillStyle=ctx.strokeStyle=plotColors[i];
    const left=40,h=88+i*32;
    ctx.fillRect(left,h-17,26,6);ctx.fillText(name,left+37,h-6,1380);
    ctx.lineWidth=i?3:6;ctx.beginPath();
    v.forEach((a,j)=>{if(j)ctx.lineTo(x(j),y(a/1e5));else ctx.moveTo(x(j),y(a/1e5))});
    ctx.stroke();
  });
  ctx.fillStyle='#acbdcf';ctx.fillText('东方财富 · 共同披露日 · 分红和折算日按公布增长率衔接 · 历史表现不代表未来',40,780);
}
async function run(compare=false){
  const id=++runId;
  $('output').hidden=true;$('empty').hidden=false;
  const sets=compare?selectedSets():{[ $('name').value.trim()||'自选组合' ]:basket};
  const codes=[...new Set(Object.values(sets).flatMap(Engine.weights))];
  const missing=codes.filter(c=>!data.nav[c]?.length);
  if(missing.length){
    try{await ensureNav(codes)}catch(e){throw Error('历史净值加载失败，请稍后重试。'+e.message)}
    if(id!==runId)return;
    $('notice').textContent='';
  }
  const p=Engine.prepare(data,codes),ds=p.common,out=node('div');
  const label=compare?'所选 '+Object.keys(sets).length+' 个组合 · 同期比较':($('name').value.trim()||'自选组合');
  $('title').textContent=label;
  $('range').textContent=ds[0]+' 至 '+ds.at(-1)+' · '+ds.length+' 个共同净值日 · 最晚成立 / 首条净值日 '+p.start+' · 一次投入，不再平衡';
  out.replaceChildren();csv=[[label],[$('range').textContent],[]];
  const base=Object.entries(sets).map(([n,b])=>[n,Engine.simulate(p,b,ds)]);
  const best=base.filter(([,m])=>m.sharpe!=null).sort((a,b)=>b[1].sharpe-a[1].sharpe)[0];
  const [leader,m]=best||base[0];
  renderView=()=>viewResults(p,sets,codes);
  $('period').value='0';methodName='';fundPage=0;selectTab('combo');
  const lines=base.map(([n,r])=>[n,r.values]);
  const short=[0,1,2,3,5], period=y=>y?'近 '+y+' 年':'全共同区间';
  const scenario=[];
  for(const [n,b] of Object.entries(sets)){
    for(const staged of [false,true])for(const annual of [false,true]){
      const s=Engine.simulate(p,b,ds,annual,staged);
      scenario.push(summary(n+' · '+(staged?'分期 '+s.paid+'/12':'一次')+' · '+(annual?'每年再平衡':'不再平衡'),s));
    }
  }
  table(out,'投入方式与再平衡',header,scenario);
  const fair=[],own=[],etfs=[],members=[];
  for(const y of short){
    const win=Engine.windowDates(ds,y);
    for(const [name,b] of Object.entries(sets)) fair.push([period(y),...summary(name,win.length?Engine.simulate(p,b,win):null)]);
    for(const c of codes){
      const r=win.length?Engine.metrics(win,Engine.single(p,c,win)):null;
      fair.push([period(y),...summary(c,r)]);
      const f=p.info[c],inception=f.inception;
      const dates=Engine.windowDates(p.dates[c].filter(d=>!inception||d>=inception),y);
      const reference=dates.length?Engine.metrics(dates,Engine.single(p,c,dates)):null;
      const allLabel=inception===p.dates[c][0]?'成立以来':'首条净值以来';
      own.push([y?period(y):allLabel,...summary(c,reference)]);
      if(/ETF/i.test(f.name)&&!f.name.includes('联接')){
        const e=win.length?Engine.etf(data,p,c,win):null;
        etfs.push([c,period(y),e?.start,e?.end,pct(e?.price),pct(e?.unit),e?pct(e.gap):'暂无同日价格',pct(e?.open),pct(e?.close)]);
      }
    }
  }
  fairCards(out,fair);
  out.append(node('p','不满对应年限留空。回溯起点为周年日或前一共同净值日，向前超过 15 天留空。最差单年只统计有完整年初和年末数据的自然年。'));
  for (const c of codes){
    const f=p.info[c];
    members.push([c,f.name,f.inception||'未核实',p.dates[c][0],overseas(f)?'人民币净值含汇率影响':'人民币净值',...Object.values(sets).map(b=>b[c]?+b[c].toFixed(6)+'%':'')]);
  }
  table(out,'成分与成立日',['代码','基金名称','成立日','首条净值','币种口径',...Object.keys(sets)],members);
  table(out,'各自历史 · 不参与同期排名',['区间',...header],own);
  if(etfs.length)table(out,'场内 ETF · 未复权收盘价与单位净值',['代码','区间','起始','截止','价格收益','净值收益','收益差','期初溢价','期末溢价'],etfs);
  const report=$('report');report.replaceChildren(node('h3',label+' · 历史回测结论'));
  const say=t=>{report.append(node('p',t));csv.push([t])};
  say(ds[0]+' 至 '+ds.at(-1)+'，共 '+ds.length+' 个共同净值日。一次投入 10 万元，初始配比后持有。');
  table(report,'基准情景',['组合','年化','最大回撤','回撤峰值日','回撤谷值日','波动率','夏普','终值（元）'],base.map(([n,r])=>[n,pct(r.annual),pct(r.dd),r.ddStart,r.ddEnd,pct(r.vol),decimal(r.sharpe),money(r.final)]),false);
  if(compare)say(best?leader+' 的同期夏普最高，为 '+decimal(m.sharpe)+'。样本只覆盖各组合均有数据的时期，无法据此判断长期优劣。':'波动率不足以比较夏普。');
  else say('初始权重为 '+codes.map(c=>c+' '+Number(basket[c].toFixed(4))+'%').join('、')+'。');
  const yr=Engine.windowDates(ds,1);
  if(yr.length){
    const lastYear=Object.entries(sets).map(([name,b])=>{
      const m=Engine.simulate(p,b,yr);
      return name+' '+pct(m.total);
    });
    say('最近一年重新按初始权重投入的累计收益为 '+lastYear.join('、')+'。统计期从 '+yr[0]+' 到 '+yr.at(-1)+'。');
  }
  const hit=base.filter(([,r])=>r.annual>=.10);
  say((hit.length?'样本中年化达到 10% 的情景及最大回撤为 '+hit.map(([n,r])=>n+' '+pct(r.dd)).join('、')+'。':'基准情景均未达到年化 10%。')+'历史回撤不能确定未来达到 10% 所需承担的风险。');
  say('分期方案在每月对应日或随后首个共同日投入 1/12，未投入现金按零收益计入总资产。每年再平衡在新年首个共同日按目标权重调整已投资部分。');
  say('东方财富单位净值，分红和拆分日按披露增长率衔接，近似再投资。人民币 QDII 净值含汇率影响。净值已体现基金运作费用，未扣个人申赎费、税费及滑点，未模拟暂停申购、限额与到账时差。');
  say('按实际天数年化。波动率用共同观测收益的样本标准差乘年均观测数的平方根。夏普采用算术收益、无风险利率 0%。共同日可能漏掉非重合日的回撤。');
  say('存在幸存者偏差，未纳入已清盘基金。历史排名不代表未来，10% 是目标，无收益保证。');
  csv.push([],['日期',...lines.map(([n])=>n+' 净值')]);
  ds.forEach((d,i)=>csv.push([d,...lines.map(([,v])=>(v[i]/1e5).toFixed(8))]));
  $('output').hidden=false;$('empty').hidden=true;renderView();
}
function selectTab(name){
  for(const n of ['combo','funds','methods']){
    const active=n===name;
    $('tab-'+n).setAttribute('aria-selected',String(active));
    $('tab-'+n).tabIndex=active?0:-1;
    $('panel-'+n).hidden=!active;
  }
}
for(const n of ['combo','funds','methods']){
  $('tab-'+n).onclick=()=>selectTab(n);
  $('tab-'+n).onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
    e.preventDefault();
    const names=['combo','funds','methods'],i=names.indexOf(n);
    const next=e.key==='Home'?names[0]:e.key==='End'?names[2]:names[(i+(e.key==='ArrowRight'?1:2))%3];
    selectTab(next);$('tab-'+next).focus();
  };
}
$('period').onchange=()=>guard(()=>renderView());
function download(url,file){
  const a=node('a');a.href=url;a.download=file;document.body.append(a);a.click();a.remove();
  if(url.startsWith('blob:'))setTimeout(()=>URL.revokeObjectURL(url),2000);
}
$('csv').onclick=()=>{
  const quote=x=>{
    const s=String(x??'');
    return '"'+(/^[=+@\t\r]|^-[^0-9]/.test(s)?"'":'')+s.replaceAll('"','""')+'"';
  };
  const content=csv.map(row=>row.map(quote).join(',')).join('\r\n');
  download(URL.createObjectURL(new Blob(['\ufeff',content],{type:'text/csv;charset=utf-8'})),'基金回测.csv');
};
$('png').onclick=()=>$('plot').toBlob(blob=>download(URL.createObjectURL(blob),'净值对比.png'));
$('print').onclick=()=>window.print();
$('q').oninput=search;$('kind').onchange=search;
$('run').onclick=()=>guard(()=>run());
$('compareSelected').onclick=()=>guard(()=>run(true));
$('equal').onclick=()=>{markEdited();equal()};
$('name').oninput=invalidate;
$('restoreTemplates').onclick=()=>{hidden=[];persistHidden();renderTemplates()};
$('save').onclick=()=>guard(()=>{
  Engine.weights(basket);
  const name=$('name').value.trim();
  if(!name)throw Error('请先输入篮子名称');
  if(Object.hasOwn(saved,name)&&!confirm('覆盖同名篮子？'))return;
  // 仅保存基金代码和对应百分比权重。
  saved={...saved,[name]:Object.fromEntries(Object.entries(basket).map(([code,weight])=>[code,Number(weight)]))};
  try{localStorage.setItem(storageKey,JSON.stringify(saved))}catch{memoryOnly=true}
  listSaved();$('notice').textContent=memoryOnly?'浏览器禁止持久化，当前仅在本页保存。':'已保存在此浏览器。';
});
$('upload').onchange=async()=>{
  try{
    const d=JSON.parse(await $('upload').files[0].text());
    if(!d.nav || !Array.isArray(d.funds) || !d.funds.every(f=>/^\d{6}$/.test(f.code)&&typeof f.name==='string') || typeof d.generated!=='string')throw Error('文件不是有效行情快照');
    data=d;setup();render();guard(()=>run());
  }catch(e){$('notice').textContent=e.message}
};
async function start(){
  try{saved=JSON.parse(localStorage.getItem(storageKey)||'{}')}catch{memoryOnly=true}
  try{hidden=JSON.parse(localStorage.getItem(hiddenKey)||'[]');if(!Array.isArray(hidden))hidden=[]}catch{hidden=[]}
  const embedded=$('embedded');
  if(embedded){
    data=JSON.parse(embedded.textContent);presets=localPresets;
  }else{
    [data,presets]=await Promise.all([location.hostname==='127.0.0.1'?'/api/market':'data/snapshot.json','presets.json'].map(async path=>{
      const r=await fetch(path,{cache:'no-cache'});
      if(!r.ok)throw Error('行情尚未发布，无法读取 '+path);
      return r.json();
    }));
    delete presets._说明;
  }
  setup();render();
}
start().catch(e=>{$('stamp').textContent=e.message});
