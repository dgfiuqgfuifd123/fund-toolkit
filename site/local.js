// 本地读取持仓计算结果，不向外部发送数据。
(async()=>{
  fetch('/api/market',{cache:'no-cache'}).then(r=>r.json()).then(updateNavStamp).catch(()=>{
    document.getElementById('navStamp').textContent='净值日期加载失败';
  });
  const total=document.getElementById('total'), notice=document.getElementById('notice');
  try{
    const r=await fetch('/api/portfolio',{cache:'no-store'}), p=await r.json();
    if(p.error){total.textContent='持仓尚未配置';notice.textContent=p.error;return}
    const yuan=n=>n.toLocaleString('zh-CN',{maximumFractionDigits:2});
    total.textContent='总持仓 ¥ '+yuan(p.total);
    for(const row of p.rows){
      const card=document.createElement('div');
      card.className='card'+(Math.abs(row.difference)>3+1e-9?' alert':'');
      const title=document.createElement('h3');title.textContent=row.name;
      const value=document.createElement('b');value.textContent=row.current.toFixed(2)+'%';
      const detail=document.createElement('p');detail.textContent='目标 '+row.target+'% · 偏差 '+row.difference.toFixed(2)+' 个百分点';
      const bar=document.createElement('div');bar.className='bar';
      const fill=document.createElement('span');fill.style.width=row.current+'%';bar.append(fill);
      const trade=document.createElement('p');trade.textContent='持仓 ¥'+yuan(row.amount)+' · '+(Math.abs(row.trade)<.005?'无需调整':(row.trade>0?'买入':'卖出')+' ¥'+yuan(Math.abs(row.trade)));
      card.append(title,value,bar,detail,trade);document.getElementById('cards').append(card);
    }
  }catch(e){notice.textContent=e.message}
})();
