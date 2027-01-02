// 调仓计算仅在浏览器执行。持仓金额只写入当前浏览器的本地存储。
'use strict';
const rebHoldKey='fund-toolkit.rebalance.holdings.v1';
const rebTargetKey='fund-toolkit.rebalance.target.v1';
const rebBasketKey='fund-toolkit.baskets.v2';

// 支持每行或逗号、顿号分隔的代码与人民币金额。
function parseHoldings(text){
  const tokens=text.trim().split(/[\s,，、;；]+/).filter(Boolean),rows={};
  if(!tokens.length||tokens.length%2)throw Error('请按每行一个代码和金额填写');
  for(let i=0;i<tokens.length;i+=2){
    const c=tokens[i],n=Number(tokens[i+1]);
    if(!/^\d{6}$/.test(c)||!Number.isFinite(n)||n<0||!/^(?:\d+)(?:\.\d+)?$/.test(tokens[i+1]))throw Error('代码或金额格式有误 · '+c);
    if(Object.hasOwn(rows,c))throw Error(c+' 重复，请合并金额');
    rows[c]=n;
  }
  return rows;
}
// 按最大余数法分配整数元，余数相同优先金额较大的行。
function allocateYuan(entries,total){
  const parts=entries.map(([code,value])=>({code,value,units:Math.floor(value),remainder:value-Math.floor(value)}));
  let left=total-parts.reduce((s,p)=>s+p.units,0);
  const ordered=[...parts].sort((a,b)=>b.remainder-a.remainder||b.value-a.value||a.code.localeCompare(b.code));
  for(let i=0;i<left;i++)ordered[i%ordered.length].units++;
  return Object.fromEntries(parts.map(p=>[p.code,p.units]));
}
// 限额未知时不推测可买天数，暂停状态优先于数值限额。
function calculateRebalance(hold,target,subscriptions){
  const sum=Object.values(hold).reduce((a,b)=>a+b,0);
  if(!(sum>0))throw Error('请填写大于零的总持仓金额');
  const totalWeight=Object.values(target).reduce((a,b)=>a+b,0);
  if(!Object.keys(target).length||Math.abs(totalWeight-100)>1e-8||Object.values(target).some(w=>!Number.isFinite(w)||w<=0))throw Error('目标权重必须为正且合计 100%');
  const total=Math.round(sum);
  const currentUnits=allocateYuan(Object.entries(hold),total);
  const targetUnits=allocateYuan(Object.entries(target).map(([c,w])=>[c,total*w/totalWeight]),total);
  let buy=0,sell=0;
  const rows=[...new Set([...Object.keys(hold),...Object.keys(target)])].map(code=>{
    const amount=currentUnits[code]||0,weight=target[code]||0,desired=targetUnits[code]||0;
    const change=desired-amount;
    const record=subscriptions[code],raw=record?.[0]||'',limit=record?.[1];
    let days=null,limitText='限额未披露';
    if(/暂停|停止/.test(raw)||limit===0){
      limitText='暂停申购，需替代或等待';
    }else if(typeof limit==='number'&&Number.isFinite(limit)&&limit>0){
      if(limit>=1e10)limitText='源站大额标记，实际限额待确认';
      else {limitText=limit.toLocaleString('zh-CN')+' 元 / 日';if(change>0)days=Math.ceil(change/limit)}
    }else if(raw)limitText=raw+' · 限额未披露';
    if(change>0)buy+=change;if(change<0)sell-=change;
    return {code,amount,current:total?amount/total*100:0,weight,desired,change,
      tag:!(hold[code]>0)&&weight>0?'新建仓':hold[code]>0&&weight===0?'清仓':'',
      limitText,days,paused:limitText.startsWith('暂停')};
  });
  return {sum:total,buy,sell,rows};
}
if(typeof module!=='undefined')module.exports={parseHoldings,calculateRebalance,allocateYuan};
if(typeof document!=='undefined')initRebalance();
async function initRebalance(){
  const $=id=>document.getElementById(id);
  const el=(tag,text='')=>{const n=document.createElement(tag);n.textContent=text;return n};
  const button=(text,fn)=>{const b=el('button',text);b.type='button';b.onclick=()=>{try{fn()}catch(e){message(e.message)}};return b};
  const message=t=>$('message').textContent=t;
  const money=n=>Math.round(n).toLocaleString('zh-CN');
  const pct=n=>Number(n.toFixed(1))+'%';
  let hold={},target={},funds=new Map(),subs={},ready=false;
  const controls=['pasteHold','pasteTarget','loadTarget','searchFund','exportTarget','savedTarget'];
  for(const id of controls)$(id).disabled=true;
  function read(key){try{const v=JSON.parse(localStorage.getItem(key)||'{}');return v&&typeof v==='object'&&!Array.isArray(v)?v:{}}catch{return {}}}
  function persist(){
    try{localStorage.setItem(rebHoldKey,JSON.stringify(hold));localStorage.setItem(rebTargetKey,JSON.stringify(target))}
    catch{message('浏览器禁止本地保存，请检查存储权限。')}
  }
  function name(c){return (funds.get(c)?.name||'目录未收录')+' · '+c}
  function drawResult(){
    const summary=$('summary'),table=$('trades');summary.replaceChildren();table.replaceChildren();
    if(!ready){summary.append(el('p','正在加载基金目录和限额…'));return}
    try{
      const r=calculateRebalance(hold,target,subs);
      summary.append(el('p','总资产 '+money(r.sum)+' 元 · 需买入 '+money(r.buy)+' 元 · 需卖出 '+money(r.sell)+' 元'));
      const t=el('table'),head=el('tr');
      for(const label of ['基金','现有金额','现有占比','目标占比','目标金额','差额','申购限额 / 天数'])head.append(el('th',label));
      t.append(head);
      for(const row of r.rows){
        const tr=el('tr'),label=el('td',name(row.code)+(row.tag?' · '+row.tag:''));
        const diff=el('td',(row.change>0?'买入 +':row.change<0?'卖出 −':'')+money(Math.abs(row.change)));
        diff.className=row.change>0?'gain':row.change<0?'loss':'';
        const limit=el('td',row.change<=0?'—':row.limitText+(row.days==null?'':' · 预计 '+row.days+' 天'));
        if(row.change>0&&row.paused)limit.className='changed';
        tr.append(label,el('td',money(row.amount)),el('td',pct(row.current)),el('td',pct(row.weight)),el('td',money(row.desired)),diff,limit);
        [...tr.children].forEach((cell,i)=>cell.dataset.label=['基金','现有金额','现有占比','目标占比','目标金额','差额','申购限额 / 天数'][i]);t.append(tr);
      }
      const scroll=el('div');scroll.className='scroll';scroll.append(t);table.append(scroll);
    }catch(e){summary.append(el('p',e.message))}
  }
  function rows(){
    $('holdRows').replaceChildren();$('targetRows').replaceChildren();
    for(const [code,amount] of Object.entries(hold)){
      const line=el('div');line.className='member';
      const input=el('input');input.type='number';input.min=0;input.step='any';input.value=amount;input.setAttribute('aria-label',code+' 金额');
      input.oninput=()=>{const n=Number(input.value);if(Number.isFinite(n)&&n>=0){hold[code]=n;persist();drawResult()}};
      line.append(el('span',name(code)),input,button('删除',()=>{delete hold[code];persist();rows()}));$('holdRows').append(line);
    }
    for(const [code,w] of Object.entries(target))$('targetRows').append(el('p',name(code)+' · '+pct(w)));
    drawResult();
  }
  function setHold(next){hold=next;persist();rows();message('持仓已保存至当前浏览器。')}
  function setTarget(next){Engine.weights(next);target=next;persist();rows();message('目标组合已更新。')}
  function known(codes){const missing=codes.filter(c=>!funds.has(c));if(missing.length)throw Error('目录未收录 '+missing.join('、'))}
  $('pasteHold').onclick=()=>transferDialog('导入现有持仓',(body,close)=>{
    const input=el('textarea'),preview=el('p');input.rows=6;input.placeholder='006373 9213';
    let parsed=null;
    const confirm=button('确认替换持仓',()=>{if(!parsed)return;setHold(parsed);close()});confirm.disabled=true;
    input.oninput=()=>{parsed=null;confirm.disabled=true;preview.textContent='请重新预览。'};
    body.append(input,button('预览清单',()=>{
      try{const h=parseHoldings(input.value);known(Object.keys(h));parsed=h;preview.textContent=Object.entries(h).map(([c,n])=>name(c)+' · '+money(n)+' 元').join('；');confirm.disabled=false}
      catch(e){preview.textContent=e.message;confirm.disabled=true}
    }),preview,confirm,button('取消',close));
  });
  $('pasteTarget').onclick=()=>importBasketDialog((name,b)=>{known(Object.keys(b));setTarget(b)});
  $('exportTarget').onclick=()=>{if(!Object.keys(target).length){message('请先设置目标组合。');return}copyText(basketText('目标组合',target))};
  const saved=read(rebBasketKey);
  for(const n of Object.keys(saved)){const opt=el('option',n);opt.value=n;$('savedTarget').append(opt)}
  $('loadTarget').onclick=()=>{try{const b=saved[$('savedTarget').value];if(!b)throw Error('请选择已保存篮子');known(Object.keys(b));setTarget({...b})}catch(e){message(e.message)}};
  $('searchFund').oninput=()=>{
    const q=$('searchFund').value.trim().toUpperCase(),hits=$('fundHits');hits.replaceChildren();if(!q)return;
    for(const f of [...funds.values()].filter(f=>f.code.includes(q)||f.name.toUpperCase().includes(q)).slice(0,20)){
      hits.append(button(name(f.code),()=>{if(!Object.hasOwn(hold,f.code))setHold({...hold,[f.code]:0});$('searchFund').value='';hits.replaceChildren()}));
    }
  };
  hold=read(rebHoldKey);target=read(rebTargetKey);rows();
  try{
    const response=await fetch(marketPath(),{cache:'no-cache'});if(!response.ok)throw Error('行情目录读取失败');
    const data=await response.json();funds=new Map(data.funds.map(f=>[f.code,f]));
    subs=data.subscriptions||Object.fromEntries((data.purchase||[]).map(r=>[r.code,[r.raw_status||r.status,r.daily_limit]]));
    updateNavStamp(data);
    $('stamp').textContent='申购快照 '+(data.subscription_time||data.generated||'日期未知');
    ready=true;for(const id of controls)$(id).disabled=false;rows();
  }catch(e){message(e.message+'，请刷新重试。');$('summary').replaceChildren(el('p','目录加载失败，请刷新重试。'));$('stamp').textContent='行情加载失败'}
}
