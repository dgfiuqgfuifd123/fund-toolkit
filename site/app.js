// 详情、自选和回测共用的公开行情、浏览器缓存与自选代码。
'use strict';
const watchKey='fund-toolkit.watch.v1', draftKey='fund-toolkit.draft.v1';
const WATCH_LIMIT=100;
function selectionHint(count){
  return count>Engine.basketLimit?'回测最多选 '+Engine.basketLimit+' 只，请取消 '+(count-Engine.basketLimit)+' 只。':'';
}
function watchCodes(){
  try{
    const list=JSON.parse(localStorage.getItem(watchKey)||'[]');
    return [...new Set(list.filter(c=>typeof c==='string'&&/^\d{6}$/.test(c)))];
  }catch{return []}
}
function marketPath(){
  return location.hostname==='127.0.0.1'?'/api/market':'data/snapshot.json';
}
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
      try{
      const db=req.result,tx=db.transaction('nav',rows?'readwrite':'readonly');
      const op=rows?tx.objectStore('nav').put({rows,at:Date.now()},code):tx.objectStore('nav').get(code);
      op.onsuccess=()=>resolve(rows?null:op.result||null);
      op.onerror=()=>resolve(null);tx.oncomplete=()=>db.close();tx.onerror=()=>{db.close();resolve(null)};
      }catch{resolve(null)}
    };
  });
}

const loadingNav=new Map();
async function getNav(data,code){
  if(data.nav[code]?.length)return data.nav[code];
  if(!loadingNav.has(code)){
    const job=(async()=>{
      const cached=await navCache(code).catch(()=>null);
      if(cached?.rows?.length && Date.now()-cached.at<86400000)return cached.rows;
      const rows=await loadRemoteNav(code);
      await navCache(code,rows).catch(()=>null);
      return rows;
    })();
    loadingNav.set(code,job.finally(()=>loadingNav.delete(code)));
  }
  return data.nav[code]=await loadingNav.get(code);
}

// 同一套色值用于图例、曲线和导出的图片。窄屏减少刻度，保留可读字号。
const plotColors=['#176653','#325fb3','#99520d','#754aa1','#aa3d67'];
function signedCell(el,value){
  if(value>0)el.classList.add('gain');
  if(value<0)el.classList.add('loss');
  return el;
}
function drawSeries(canvas,dates,series,asPercent=false,exportTitle=''){
  const exporting=!!exportTitle,w=exporting?1500:canvas.clientWidth;
  if(!w||dates.length<2)return;
  const h=exporting?800:Math.max(225,Math.min(440,Math.round(w*.48)));
  const scale=exporting?1:Math.min(3,window.devicePixelRatio||1);
  canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
  const ctx=canvas.getContext('2d');
  ctx.scale(scale,scale);
  ctx.fillStyle='#ffffff';ctx.fillRect(0,0,w,h);
  if(exporting){
    ctx.font='bold 30px sans-serif';ctx.fillStyle='#283733';
    ctx.fillText(exportTitle+'  ·  一次投入，不再平衡',38,48,1400);
    ctx.font='24px sans-serif';
    series.forEach(([name],i)=>{
      ctx.fillStyle=plotColors[i];ctx.fillRect(40,71+i*32,26,6);
      ctx.fillText(name,77,82+i*32,1380);
    });
    ctx.fillStyle='#576960';
    ctx.fillText('东方财富 · 共同披露日 · 分红和折算日按公布增长率衔接 · 历史表现不代表未来',40,780);
  }
  const fmt=n=>asPercent?(n*100).toFixed(2)+'%':n.toFixed(2);
  const level=v=>v/1e5-(asPercent?1:0);
  let min=Infinity,max=-Infinity;
  for(const [,vs] of series)for(const v of vs){min=Math.min(min,level(v));max=Math.max(max,level(v))}
  const pad=(max-min)*.09||.01;min-=pad;max+=pad;
  ctx.font=exporting?'24px sans-serif':w<520?'12px sans-serif':'14px sans-serif';
  const left=Math.ceil(Math.max(ctx.measureText(fmt(min)).width,ctx.measureText(fmt(max)).width))+(exporting?40:12);
  const top=exporting?90+series.length*32:16,bottom=h-(exporting?120:33),right=w-(exporting?44:8);
  const x=i=>left+i/(dates.length-1)*(right-left),y=v=>bottom-(v-min)/(max-min)*(bottom-top);
  ctx.fillStyle='#576960';ctx.strokeStyle='#dae4de';ctx.lineWidth=exporting?2:1;
  for(let i=0;i<=4;i++){
    const n=min+(max-min)*i/4;
    ctx.fillText(fmt(n),exporting?20:1,y(n)+(exporting?8:4));
    ctx.beginPath();ctx.moveTo(left,y(n));ctx.lineTo(right,y(n));ctx.stroke();
  }
  const ticks=Math.min(dates.length-1,w<470?1:w<770?3:5);
  for(let i=0;i<=ticks;i++){
    const k=Math.round((dates.length-1)*i/ticks);
    ctx.textAlign=i===0?'left':i===ticks?'right':'center';
    ctx.fillText(dates[k],i===0?left:i===ticks?right:x(k),bottom+(exporting?49:24));
  }
  ctx.lineJoin='round';ctx.lineCap='round';ctx.lineWidth=exporting?4:2;
  series.forEach(([,vs],i)=>{
    ctx.strokeStyle=plotColors[i];ctx.beginPath();
    vs.forEach((v,j)=>j?ctx.lineTo(x(j),y(level(v))):ctx.moveTo(x(j),y(level(v))));
    ctx.stroke();
  });
}
// 每页同一时刻只保留一张动态图，避免重复监听或切换详情后占用内存。
let chartObserver;
function displaySeries(canvas,dates,series,asPercent=false){
  chartObserver?.disconnect();
  let width=0;
  function paint(){
    if(width===canvas.clientWidth)return;
    width=canvas.clientWidth;
    drawSeries(canvas,dates,series,asPercent);
  }
  chartObserver=new ResizeObserver(paint);
  chartObserver.observe(canvas);paint();
}

// 文字交换只包含基金代码、权重和用户填写的篮子名称。
function parseBasketText(text){
  const codes=[...text.matchAll(/(?<!\d)\d{6}(?!\d)/g)], rows=[],seen=new Set();
  if(!codes.length)throw Error('没有识别到六位基金代码');
  for(let i=0;i<codes.length;i++){
    const m=codes[i],code=m[0],part=text.slice(m.index+6,codes[i+1]?.index??text.length);
    const weights=[...part.matchAll(/(\d+(?:\.\d+)?)\s*[%％]/g)];
    if(weights.length!==1)throw Error(code+' 需要且只能有一个紧随代码的权重百分比');
    if(seen.has(code))throw Error(code+' 重复，请合并后导入');
    const weight=Number(weights[0][1]);
    if(!Number.isFinite(weight)||weight<=0)throw Error(code+' 权重必须大于零');
    seen.add(code);rows.push({code,weight});
  }
  const prefix=text.slice(0,codes[0].index).trim().split(/\r?\n/)[0].trim();
  return {name:prefix.replace(/[，,；;]+$/,'').slice(0,36),rows};
}
// 权重展示最多一位小数，计算与导出保留原始精度。
function weightLabel(w){return Number(w.toFixed(1))+'%'}
function basketText(name,b){
  return name+'\n'+Object.entries(b).map(([c,w])=>c+' '+Number(w.toFixed(8))+'%').join('\n');
}
function transferDialog(title,build){
  const d=document.createElement('dialog');d.className='transferDialog';
  const h=document.createElement('h2');h.textContent=title;
  const body=document.createElement('div');d.append(h,body);document.body.append(d);
  const close=()=>{if(typeof d.close==='function')d.close();else d.remove()};
  try{
    build(body,close);
    d.addEventListener('close',()=>d.remove(),{once:true});
    if(typeof d.showModal==='function')d.showModal();
    else {d.setAttribute('open','');d.classList.add('dialogFallback')}
  }catch(e){
    d.remove();
    const msg=document.getElementById('notice')||document.getElementById('message');
    if(msg)msg.textContent='打开导入窗口失败，请刷新网页。'+e.message;
    else throw e;
  }
}
function transferButton(label,fn){
  const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;return b;
}
async function copyText(text){
  try{if(!navigator.clipboard)throw Error();await navigator.clipboard.writeText(text)}
  catch{
    transferDialog('复制文字', (body,close)=>{
      const t=document.createElement('textarea');t.value=text;t.readOnly=true;
      const p=document.createElement('p');p.textContent='浏览器未允许自动复制，请长按或全选下方文字复制。';
      body.append(p,t,transferButton('关闭',close));t.focus();t.select();
    });
  }
}
function importBasketDialog(apply){
  transferDialog('文字导入篮子',(body,close)=>{
    const input=document.createElement('textarea'),preview=document.createElement('div'),msg=document.createElement('p');
    input.placeholder='胖胖10%方案v2\n017641 20%\n161130 16%';input.rows=6;
    msg.setAttribute('role','status');let parsed=null;
    const confirm=transferButton('确认导入',()=>{
      if(!parsed)return;
      try{Engine.weights(Object.fromEntries(parsed.rows.map(r=>[r.code,r.weight])));
        apply(parsed.name||'导入篮子',Object.fromEntries(parsed.rows.map(r=>[r.code,r.weight])));close();
      }catch(e){msg.textContent=e.message}
    });
    const normalize=transferButton('按比例归一化',()=>{
      const total=parsed.rows.reduce((s,r)=>s+r.weight,0);
      parsed.rows.forEach(r=>r.weight=r.weight/total*100);render();
    });
    function render(){
      preview.replaceChildren();
      const name=document.createElement('input');name.value=parsed.name||'导入篮子';name.setAttribute('aria-label','篮子名称');
      name.oninput=()=>parsed.name=name.value.trim().slice(0,36);
      preview.append(name);
      for(const r of parsed.rows){const line=document.createElement('p');line.textContent=r.code+' · '+weightLabel(r.weight);preview.append(line)}
      const total=parsed.rows.reduce((s,r)=>s+r.weight,0),ok=Math.abs(total-100)<1e-8;
      msg.textContent='共 '+parsed.rows.length+' 只，合计 '+weightLabel(total)+(ok?'':'，请归一化后确认。');
      confirm.disabled=!ok;normalize.disabled=ok;
    }
    input.oninput=()=>{parsed=null;preview.replaceChildren();confirm.disabled=true;normalize.disabled=true;msg.textContent='请重新预览。'};
    const read=transferButton('预览清单',()=>{
      try{const r=parseBasketText(input.value);if(r.rows.length>Engine.basketLimit)throw Error('篮子最多 15 只');parsed=r;render()}
      catch(e){parsed=null;preview.replaceChildren();msg.textContent=e.message;confirm.disabled=true;normalize.disabled=true}
    });
    confirm.disabled=normalize.disabled=true;
    body.append(input,read,preview,msg,normalize,confirm,transferButton('取消',close));
  });
}
function importWatchDialog(apply){
  transferDialog('文字导入自选',(body,close)=>{
    const t=document.createElement('textarea'),msg=document.createElement('p');t.rows=7;t.placeholder='017641\n161130';
    const confirm=transferButton('确认导入',()=>{try{apply(codes);close()}catch(e){msg.textContent=e.message}});
    let codes=[];confirm.disabled=true;
    const preview=transferButton('预览代码',()=>{
      const lines=t.value.trim().split(/\s+/).filter(Boolean);
      if(!lines.length||lines.some(c=>!/^\d{6}$/.test(c))){msg.textContent='请每行填写一个六位代码。';confirm.disabled=true;return}
      codes=[...new Set(lines)];msg.textContent=codes.length+' 只 · '+codes.join('、');confirm.disabled=false;
    });
    t.oninput=()=>{confirm.disabled=true;msg.textContent='请重新预览。'};
    body.append(t,preview,msg,confirm,transferButton('取消',close));
  });
}

// 显示快照内实际净值的最新日期，单只基金日期以详情为准。
function updateNavStamp(data){
  const label=document.getElementById('navStamp');if(!label)return;
  let latest='';
  for(const points of Object.values(data.nav||{})){
    const d=points?.at(-1)?.[0];if(typeof d==='string'&&d>latest)latest=d;
  }
  label.textContent=latest?'净值数据截至'+latest+'（已载入数据的最新日期）':'净值日期暂无数据';
}
