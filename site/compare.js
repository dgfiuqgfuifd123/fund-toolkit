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

const sample={'017641':100/3,'161130':100/3,'000216':100/3};
let data, presets, funds, basket={}, saved={}, hidden=[], csv=[], memoryOnly=false, runId=0;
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
    $('notice').textContent='';updateSelection();foldBaskets();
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
function confirmChange(title,message){
  const dialog=$('confirmBox');
  $('confirmTitle').textContent=title;$('confirmText').textContent=message;
  dialog.returnValue='';
  return new Promise(resolve=>{
    dialog.addEventListener('close',()=>resolve(dialog.returnValue==='ok'),{once:true});
    dialog.showModal();
  });
}
function guard(fn){
  $('notice').textContent=''; $('command').textContent='';
  try{const result=fn();if(result?.catch)result.catch(e=>{$('notice').textContent=e.message})}catch(e){$('notice').textContent=e.message}
}
function invalidate(){
  runId++;
  $('output').hidden=true;$('empty').hidden=false;$('notice').textContent='';$('command').textContent='';
  const t=Object.values(basket).reduce((s,v)=>s+v,0);
  $('sum').textContent='合计 '+weightLabel(t);
  $('sum').style.color=Math.abs(t-100)<1e-8?'var(--mint)':'var(--warning)';
}
function markEdited(){
  if ($('name').value==='验收 · 三只等权'||Object.hasOwn(presets,$('name').value)) $('name').value='';
}
function render(){
  invalidate();
  if($('watchPicker').open)watchPicker();
  const list=$('members');list.replaceChildren();
  $('count').textContent=Object.keys(basket).length+' / 15';
  for (const [c,w] of Object.entries(basket)){
    const f=funds.get(c), row=node('div'),label=node('span',f?.name||c);
    label.append(node('br'),node('small',c+' · '+(data.nav[c]?.length?'已缓存':'待补行情')));
    row.className='member';
    const input=node('input');input.type='number';input.step='any';input.min=0;input.max=100;
    input.value=Number(w.toFixed(1));input.setAttribute('aria-label',c+' 百分比权重');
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
// 最近使用记录只包含篮子名称和类型。
const recentKey='fund-toolkit.recent.v1';
let recent=[],expanded=false;
try{recent=JSON.parse(localStorage.getItem(recentKey)||'[]');if(!Array.isArray(recent))recent=[]}catch{}
function remember(type,name){
  const key=pickKey(type,name);
  recent=[key,...recent.filter(x=>x!==key)].slice(0,200);
  try{localStorage.setItem(recentKey,JSON.stringify(recent))}catch{}
  foldBaskets();
}
function foldBaskets(){
  const rows=[...$('savedButtons').children,...$('presets').children];
  const ordered=[...rows].sort((a,b)=>{
    const rank=r=>recent.includes(r.dataset.key)?recent.indexOf(r.dataset.key):Infinity;
    return rank(a)-rank(b)||0;
  });
  const query=$('basketSearch').value.trim().toLocaleLowerCase();
  const matches=ordered.filter(r=>JSON.parse(r.dataset.key)[1].toLocaleLowerCase().includes(query));
  const visible=new Set(query?matches:ordered.slice(0,5));
  for(const row of rows)row.hidden=query?!visible.has(row):!expanded&&!visible.has(row)&&!selected.has(row.dataset.key);
  $('basketSearchStatus').textContent=query?'找到 '+matches.length+' 个篮子':'';
  const toggle=$('expandBaskets');toggle.hidden=!!query||rows.length<=5;
  toggle.textContent=expanded?'收起至最近 5 个':'展开全部（'+rows.length+'）';
  toggle.setAttribute('aria-expanded',String(expanded));
}
$('expandBaskets').onclick=()=>{expanded=!expanded;foldBaskets()};
$('basketSearch').oninput=foldBaskets;
function listSaved(){
  const box=$('savedButtons');box.replaceChildren();
  for(const [name,b] of Object.entries(saved)){
    const row=node('div');row.className='templateRow';row.dataset.key=pickKey('saved',name);
    row.append(pickBox('saved',name),btn(name,()=>{remember('saved',name);load(b,name);return run()}),btn('复制为文字',()=>copyText(basketText(name,b))),btn('删除',async()=>{
      if(!await confirmChange('删除篮子','删除此浏览器中的篮子「'+name+'」？'))return;
      const next={...saved};delete next[name];
      try{localStorage.setItem(storageKey,JSON.stringify(next))}catch{throw Error('无法更新浏览器存储')}
      selected.delete(pickKey('saved',name));saved=next;listSaved();updateSelection();$('notice').textContent='篮子已删除。';
    }));
    box.append(row);
  }
  foldBaskets();
}
function load(b,name){
  Engine.weights(b);basket={...b};$('name').value=name;render();
  $('q').value='';$('kind').value='';search();
}
function overseas(f){return /QDII|海外|国际龙头|日经|DAX/i.test(f.name+f.type)}
async function ensureNav(codes){
  const missing=codes.filter(c=>!data.nav[c]?.length);
  for(let i=0;i<missing.length;i++){
    const c=missing[i];$('notice').textContent='正在加载 '+c+' 历史净值（'+(i+1)+' / '+missing.length+'）…';
    await getNav(data,c);
  }
}
function renderTemplates(){
  const box=$('presets');box.replaceChildren();
  for(const [name,set] of Object.entries(templates())){
    if(hidden.includes(name))continue;
    const row=node('div');row.className='templateRow';row.dataset.key=pickKey('template',name);
    row.append(pickBox('template',name),btn(name,()=>{remember('template',name);load(set,name);return run()}),btn('复制为文字',()=>copyText(basketText(name,set))),btn('删除',async()=>{
      if(!await confirmChange('删除模板','删除预置模板「'+name+'」？可随时恢复。'))return;
      selected.delete(pickKey('template',name));invalidate();hidden.push(name);persistHidden();renderTemplates();updateSelection();
    }));
    box.append(row);
  }
  foldBaskets();
  $('restoreTemplates').hidden=!hidden.some(n=>Object.hasOwn(templates(),n));
}
function persistHidden(){
  try{localStorage.setItem(hiddenKey,JSON.stringify(hidden))}
  catch{$('notice').textContent='浏览器禁止本地存储，模板变更仅在本页有效。'}
}
function setup(){
  funds=new Map(data.funds.map(f=>[f.code,f]));
  updateNavStamp(data);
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
  return m?[name,pct(m.annual),pct(m.dd),m.ddStart,m.ddEnd,pct(m.vol),decimal(m.sharpe),m.worstYear?m.worstYear+' '+pct(m.worst):'',money(m.final),pct(m.total),m.start,m.end,m.count]:[name,...Array(header.length-1).fill('')];
}
// 曲线与排名只使用完整的原组合。长期行单独报告成分缺失。
function conclusion(base){
  if(base.length===1){
    const [name,m]=base[0];
    return name+'年化收益 '+pct(m.annual)+'，最大回撤 '+pct(m.dd)+'，夏普比率 '+(decimal(m.sharpe)||'不可计算')+'。';
  }
  function best(key,title,format){
    const valid=base.filter(([,m])=>Number.isFinite(m[key]));
    if(!valid.length)return title+'无法判定';
    const value=Math.max(...valid.map(([,m])=>m[key]));
    const names=valid.filter(([,m])=>Math.abs(m[key]-value)<1e-10).map(([n])=>n);
    return names.join('、')+(names.length>1?'并列':'')+title+'（'+format(value)+'）';
  }
  return [best('annual','年化最高',pct),best('dd','回撤最小',pct),best('sharpe','风险收益比最佳，夏普最高',decimal)].join('，')+'。';
}
function portfolioCard(name,rows,color){
  const card=node('section');card.className='fairCard';
  const title=node('strong',name);title.style.color=color;card.append(title);
  const full=rows[0].m;
  card.append(node('p','全共同区间 · 10 万元终值 '+money(full.final)+' 元'));
  const table=node('table');table.className='periodTable';
  const head=node('tr');
  for(const label of ['区间','年化收益','最大回撤','性价比'])head.append(node('th',label));
  table.append(head);
  for(const row of rows){
    const tr=node('tr'),m=row.m;
    const ratio=m&&Math.abs(m.dd)>1e-12?(m.annual/Math.abs(m.dd)).toFixed(2):'—';
    tr.append(node('td',row.label),signedCell(node('td',pct(m?.annual)),m?.annual),signedCell(node('td',pct(m?.dd)),m?.dd),node('td',ratio));
    if(row.weak)tr.classList.add('weakPeriod');
    const note=node('tr'),cell=node('td',row.count+' 只 · 覆盖 '+row.cover+' · 剔除 '+(row.excluded.join('、')||'无'));
    cell.colSpan=4;cell.className='coverage';if(row.weak)note.classList.add('weakPeriod');
    if(row.weak)cell.append(node('mark','代表性不足'));
    if(!m)cell.append(node('small',row.count?'有效共同披露日不足':'无足期成分'));
    note.append(cell);table.append(tr,note);
  }
  card.append(table);
  const details=node('details');details.append(node('summary','展开详情'));
  details.append(node('p','全共同区间 · 波动率 '+(pct(full.vol)||'—')+' · 夏普 '+(decimal(full.sharpe)||'—')+' · 累计收益 '+pct(full.total)),
    node('p','最差完整年度 '+(full.worstYear?full.worstYear+' 年 '+pct(full.worst):'暂无')));
  for(const {label,m} of rows)if(m)details.append(node('p',label+' · '+m.start+' 至 '+m.end+'，回撤峰谷 '+m.ddStart+' → '+m.ddEnd));
  card.append(details);return card;
}
function renderComparison(periods,base,ds){
  $('comboCards').replaceChildren();$('plotLegend').replaceChildren();
  for(const [i,[name,rows]] of periods.entries()){
    const label=node('span'),dot=node('i');dot.style.background=plotColors[i];
    label.append(dot,node('span',name));$('plotLegend').append(label);
    $('comboCards').append(portfolioCard(name,rows,plotColors[i]));
  }
  $('conclusion').textContent=conclusion(base);
  plot(ds,base.map(([n,m])=>[n,m.values]));
}
// 仅展示回测篮子中的目标权重和基金累计收益，不读取个人持仓金额。
function renderHoldings(p,sets){
  const tabs=$('holdPeriods'),groups=$('holdGroups');
  tabs.replaceChildren();groups.replaceChildren();
  $('holdBasis').textContent='原始配置比例 · 累计收益截至 '+p.common.at(-1)+' · 点击基金查看详情';
  const entries=[];
  Object.entries(sets).forEach(([name,b],i)=>{
    const group=node('section'),title=node('h4',name),head=node('div');
    group.className='holdGroup';title.style.color=plotColors[i];head.className='holdRow holdHeading';
    const column=node('span');
    head.append(node('span','基金名称 / 代码 / 类型'),node('span','占比'),column);
    group.append(title,head);
    for(const [code,weight] of Object.entries(b)){
      const f=p.info[code],row=node('a'),identity=node('span'),result=node('span');
      row.href=($('embedded')?'https://dgfiuqgfuifd123.github.io/fund-toolkit/':'monitor.html')+'#fund/'+code;
      row.className='holdRow';row.dataset.code=code;
      identity.append(node('b',f.name),node('small',code+' · '+(f.type||'类型未披露')));
      const ratio=node('span',weightLabel(weight));
      result.className='holdReturn';row.append(identity,ratio,result);group.append(row);
      entries.push({code,result,column});
    }
    groups.append(group);
  });
  function show(years){
    for(const button of tabs.children)button.setAttribute('aria-pressed',String(+button.value===years));
    const values=new Map();
    for(const {code,result,column} of entries){
      column.textContent='近'+years+'年收益率';
      if(!values.has(code))values.set(code,Engine.holdingReturn(p,code,years));
      const value=values.get(code),inception=p.info[code].inception;
      result.className='holdReturn'+(value>0?' gain':value<0?' loss':'');
      result.textContent=value==null?'—':(value>0?'+':'')+pct(value);
      if(value==null)result.append(node('small',inception?'成立于 '+inception:'成立日未核实，首条净值 '+p.dates[code][0]));
    }
  }
  for(const y of [1,2,3,5]){
    const button=node('button','近'+y+'年');button.value=y;
    button.onclick=()=>show(y);tabs.append(button);
  }
  show(3);
}
function updatePicker(){
  const count=$('watchOptions').querySelectorAll('input:checked').length;
  const existing=Object.keys(basket).length;
  const hint=selectionHint(existing+count);
  $('pickHint').textContent='篮子已有 '+existing+' 只，已勾选 '+count+' 只。'+hint;
  $('pickHint').className=hint?'changed':'';
  $('addWatch').disabled=!count||!!hint;
}
$('watchOptions').onchange=updatePicker;
function watchPicker(){
  const box=$('watchOptions');box.replaceChildren();
  for(const code of watchCodes()){
    const label=node('label'),input=node('input');input.type='checkbox';input.value=code;
    input.disabled=Object.hasOwn(basket,code);
    label.append(input,node('span',code+' '+(funds.get(code)?.name||'目录未收录')));box.append(label);
  }
  if(!box.children.length)box.append(node('p','暂无自选，请先在基金详情中加入。'));
  updatePicker();
}
$('watchPicker').ontoggle=()=>{if($('watchPicker').open)watchPicker()};
$('addWatch').onclick=()=>guard(()=>{
  const codes=Array.from($('watchOptions').querySelectorAll('input:checked'),el=>el.value);
  if(!codes.length)return;
  const next=[...new Set([...Object.keys(basket),...codes])];
  if(selectionHint(next.length)){updatePicker();return}
  const empty=!Object.keys(basket).length;
  markEdited();
  for(const c of codes)if(!Object.hasOwn(basket,c))basket[c]=empty?100/next.length:0;
  $('watchPicker').open=false;render();
  if(!empty)$('notice').textContent='保留了原权重，请调整新增基金权重或点击一键等权。';
});
function plot(ds,lines){
  displaySeries($('plot'),ds,lines);
  $('png').onclick=()=>{
    const image=node('canvas');
    drawSeries(image,ds,lines,false,$('title').textContent);
    image.toBlob(blob=>download(URL.createObjectURL(blob),'净值对比.png'));
  };
}
async function run(compare=false,preview=null){
  const id=++runId;
  $('output').hidden=true;$('empty').hidden=false;
  const sets=preview|| (compare?selectedSets():{[$('name').value.trim()||'自选组合']:basket});
  if(compare&&!preview)for(const key of selected){const [type,name]=JSON.parse(key);remember(type,name)}
  const codes=[...new Set(Object.values(sets).flatMap(Engine.weights))];
  const missing=codes.filter(c=>!data.nav[c]?.length);
  if(missing.length){
    try{await ensureNav(codes)}catch(e){throw Error('历史净值加载失败，请稍后重试。'+e.message)}
    updateNavStamp(data);
    if(id!==runId)return;
    $('notice').textContent='';
  }
  const p=Engine.prepare(data,codes),ds=p.common,out=node('div');
  const label=compare?'所选 '+Object.keys(sets).length+' 个组合 · 同期比较':Object.keys(sets)[0];
  $('title').textContent=label;
  $('range').textContent=ds[0]+' 至 '+ds.at(-1)+' · '+ds.length+' 个共同净值日 · 最晚成立 / 首条净值日 '+p.start+' · 一次投入，不再平衡';
  out.replaceChildren();csv=[[label],[$('range').textContent],[]];
  const base=Object.entries(sets).map(([n,b])=>[n,Engine.simulate(p,b,ds)]);
  const periods=Object.entries(sets).map(([name,b])=>[name,[0,...Engine.horizons].map(years=>{
    const row=Engine.portfolioPeriod(p,b,years);
    row.label=years?'近 '+years+' 年':'全共同区间';
    row.cover=Number(row.coverage.toFixed(6))+'%';
    return row;
  })]);
  const lines=base.map(([n,r])=>[n,r.values]);
  const short=[0,...Engine.horizons], period=y=>y?'近 '+y+' 年':'全共同区间';
  const scenario=[];
  for(const [n,b] of Object.entries(sets)){
    for(const staged of [false,true])for(const annual of [false,true]){
      const s=Engine.simulate(p,b,ds,annual,staged);
      scenario.push(summary(n+' · '+(staged?'分期 '+s.paid+'/12':'一次')+' · '+(annual?'每年再平衡':'不再平衡'),s));
    }
  }
  table(out,'投入方式与再平衡',header,scenario);
  csv.push(['组合分期 · 按可用历史归一化'],['区间',...header,'成分数','原权重覆盖','剔除代码','代表性']);
  for(const [name,rows] of periods)for(const r of rows){
    csv.push([r.label,...summary(name,r.m),r.count,r.cover,r.excluded.join('、')||'无',r.weak?'代表性不足':'']);
  }
  csv.push([]);
  const fair=[],own=[],members=[];
  for(const y of short){
    const win=Engine.windowDates(ds,y);

    for(const c of codes){
      const r=win.length?Engine.metrics(win,Engine.single(p,c,win)):null;
      fair.push([period(y),...summary(c,r)]);
      const f=p.info[c],inception=f.inception;
      const dates=Engine.windowDates(p.dates[c].filter(d=>!inception||d>=inception),y);
      const reference=dates.length?Engine.metrics(dates,Engine.single(p,c,dates)):null;
      const allLabel=inception===p.dates[c][0]?'成立以来':'首条净值以来';
      own.push([y?period(y):allLabel,...summary(c,reference)]);
    }
  }
  csv.push(['单只基金 · 共同窗口'],['区间',...header],...fair,[]);
  for (const c of codes){
    const f=p.info[c];
    members.push([c,f.name,f.inception||'未核实',p.dates[c][0],overseas(f)?'人民币净值含汇率影响':'人民币净值',...Object.values(sets).map(b=>b[c]?weightLabel(b[c]):'')]);
  }
  table(out,'成分与成立日',['代码','基金名称','成立日','首条净值','币种口径',...Object.keys(sets)],members);
  table(out,'各自历史 · 不参与同期排名',['区间',...header],own);
  const report=$('report');report.replaceChildren(node('h3',label+' · 历史回测结论'));
  const say=t=>{report.append(node('p',t));csv.push([t])};
  say(ds[0]+' 至 '+ds.at(-1)+'，共 '+ds.length+' 个共同净值日。一次投入 10 万元，初始配比后持有。');
  table(report,'基准情景',['组合','年化','最大回撤','回撤峰值日','回撤谷值日','波动率','夏普','终值（元）'],base.map(([n,r])=>[n,pct(r.annual),pct(r.dd),r.ddStart,r.ddEnd,pct(r.vol),decimal(r.sharpe),money(r.final)]),false);
  say(conclusion(base));
  say('全共同区间使用全部成分。分年限表按合格成分归一化，剔除后的结果不参与排名。');
  if(!compare)say('初始权重为 '+codes.map(c=>c+' '+weightLabel(Object.values(sets)[0][c])).join('、')+'。');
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
  renderComparison(periods,base,ds);
  renderHoldings(p,sets);
  $('reportBox').open=false;
  $('output').hidden=false;$('empty').hidden=true;
  if(!preview)$('output').scrollIntoView({block:'start'});
}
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

$('print').onclick=()=>window.print();
$('q').oninput=search;$('kind').onchange=search;
$('run').onclick=()=>guard(()=>run());
$('compareSelected').onclick=()=>guard(()=>run(true));
$('equal').onclick=()=>{markEdited();equal()};
$('name').oninput=invalidate;
$('restoreTemplates').onclick=()=>{hidden=[];persistHidden();renderTemplates()};
document.getElementById('importBasket').onclick=()=>importBasketDialog((name,b)=>{
  if(!funds)throw Error('请等待基金目录加载');
  const unknown=Object.keys(b).filter(c=>!funds.has(c));
  if(unknown.length)throw Error('目录未收录 '+unknown.join('、'));
  load(b,name);$('notice').textContent='已导入编辑区，可回测或保存。';
});
$('save').onclick=()=>guard(async()=>{
  Engine.weights(basket);
  const name=$('name').value.trim();
  if(!name)throw Error('请先输入篮子名称');
  if(Object.hasOwn(saved,name)&&!await confirmChange('覆盖篮子','确认覆盖已有的「'+name+'」？'))return;
  // 仅保存基金代码和对应百分比权重。
  saved={...saved,[name]:Object.fromEntries(Object.entries(basket).map(([code,weight])=>[code,Number(weight)]))};
  try{localStorage.setItem(storageKey,JSON.stringify(saved))}catch{memoryOnly=true}
  remember('saved',name);listSaved();$('notice').textContent=memoryOnly?'浏览器禁止持久化，当前仅在本页保存。':'已保存在此浏览器。';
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
    [data,presets]=await Promise.all([marketPath(),'presets.json'].map(async path=>{
      const r=await fetch(path,{cache:'no-cache'});
      if(!r.ok)throw Error('行情尚未发布，无法读取 '+path);
      return r.json();
    }));
    delete presets._说明;
  }
  setup();render();
  if(location.hash==='#from-watch'){
    history.replaceState(null,'',location.pathname);
    const codes=JSON.parse(sessionStorage.getItem(draftKey)||'[]');
    sessionStorage.removeItem(draftKey);
    if(selectionHint(codes.length)){$('notice').textContent=selectionHint(codes.length);return}
    if(codes.length){
      load(Object.fromEntries(codes.map(c=>[c,100/codes.length])),'自选等权');
      guard(()=>run());
    }
  }else{
    // 仅预览已有公开净值的模板，保持编辑区为空，避免自动请求个人自选。
    const first=Object.entries(templates()).find(([n,b])=>!hidden.includes(n)&&Object.keys(b).every(c=>data.nav[c]?.length));
    if(first)guard(()=>run(false,{[first[0]]:first[1]}));
  }
}
start().catch(e=>{$('stamp').textContent=e.message});
