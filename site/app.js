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
