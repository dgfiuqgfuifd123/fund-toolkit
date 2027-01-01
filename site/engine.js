// 基于共同披露日计算收益和风险，所有金额均在浏览器本地模拟。
const Engine = (() => {
  const day = d => Date.parse(d+'T00:00:00Z')/86400000;
  const span = (a,b) => (day(b)-day(a))/365.2425;
  const shift = (d,months) => {
    const date = new Date(d+'T00:00:00Z'), n = date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth()+months);
    const last = new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0));
    date.setUTCDate(Math.min(n,last.getUTCDate()));
    return date.toISOString().slice(0,10);
  };
  const basketLimit=15;
  function weights(b) {
    const codes=Object.keys(b), w=Object.values(b);
    if (!codes.length || codes.length>basketLimit || codes.some(c=>!/^\d{6}$/.test(c))) throw Error('请选择 1 至 15 只不同基金');
    if (w.some(x=>!Number.isFinite(x)||x<=0) || Math.abs(w.reduce((a,x)=>a+x,0)-100)>1e-8)
      throw Error('每项权重须大于零，合计须为 100%');
    return codes;
  }
  function prepare(data,codes,allowForeign=false) {
    const idx={}, dates={}, info=Object.fromEntries(data.funds.filter(f=>codes.includes(f.code)).map(f=>[f.code,f]));
    for (const c of codes) {
      const rows=data.nav[c], f=info[c];
      if (!f || !Array.isArray(rows) || rows.length<2) throw Error(c+' 缺少净值，请先补充行情');
      if (!allowForeign && /美元|港元|港币|欧元|英镑|日元|澳元|加元|新加坡元/.test(f.name.replace(/日经/g,'')) && !f.name.includes('人民币'))
        throw Error(c+' 可能为外币份额，需先统一为人民币计价');
      idx[c]=new Map();
      let prev='',factor=1,unit=1;
      for (const [d,v,g] of rows) {
        if (!/^\d{4}-\d\d-\d\d$/.test(d) || !Number.isFinite(day(d)) || d<=prev || !(v>0 && Number.isFinite(v)))
          throw Error(c+' 日期或净值异常');
        if (g!==undefined) {
          if (!Number.isFinite(g)||g<=-100) throw Error(c+' 除息或折算日数据不可用');
          if (prev) factor*=unit*(1+g/100)/v;
        }
        idx[c].set(d,v*factor);
        prev=d; unit=v;
      }
      dates[c]=[...idx[c].keys()];
    }
    const start=codes.map(c=>info[c].inception||dates[c][0]).sort().pop();
    const common=dates[codes[0]].filter(d=>d>=start && codes.every(c=>idx[c].has(d)));
    if (common.length<2) throw Error('共同披露日不足两天，无法比较');
    return {idx,dates,common,info,start};
  }
  // 使用周年日当天或之前最近的共同观测，起始历史不够时留空。
  function windowDates(ds,years) {
    if (!years) return ds;
    const cutoff=shift(ds.at(-1),-12*years);
    if (ds[0]>cutoff) return [];
    let i=ds.findIndex(d=>d>cutoff)-1;
    if (i<0 || day(cutoff)-day(ds[i])>15) return [];
    return ds.slice(i);
  }
  function metrics(ds,values) {
    if (ds.length<2 || ds.length!==values.length) throw Error('观察点不足');
    const start=ds[0], end=ds.at(-1), years=span(start,end);
    const n=ds.length-1, freq=n/years, ret=[];
    let peak=values[0],dd=0,peakDate=ds[0],ddStart=ds[0],ddEnd=ds[0];
    for(let i=1;i<=n;i++){
      const v=values[i];
      if(v>peak){peak=v;peakDate=ds[i]}
      if(v/peak-1<dd){dd=v/peak-1;ddStart=peakDate;ddEnd=ds[i]}
      ret.push(v/values[i-1]-1);
    }
    const avg=ret.reduce((s,x)=>s+x,0)/n;
    const vol=n>1 ? Math.sqrt(ret.reduce((s,x)=>s+(x-avg)**2,0)/(n-1)*freq) : null;
    const fullYears=[];
    for(let y=+start.slice(0,4)+1;y<=+end.slice(0,4);y++){
      let a=ds.findIndex(d=>d>=y+'-01-01')-1;
      let b=ds.findIndex(d=>d>y+'-12-31');
      b=b<0?n:b-1;
      if (end>=y+"-12-31" && a>=0 && b>a && day(y+'-12-31')-day(ds[b])<=7 && day(y+'-01-01')-day(ds[a])<=8)
        fullYears.push([y,values[b]/values[a]-1]);
    }
    const worst=fullYears.sort((a,b)=>a[1]-b[1])[0];
    const total=values[n]/values[0]-1;
    return {start,end,count:n+1,total,ddStart,ddEnd,annual:(1+total)**(1/years)-1,dd,vol,
      sharpe:vol>1e-12?avg*freq/vol:null,worstYear:worst?.[0],worst:worst?.[1],final:100000*(1+total)};
  }
  function single(p,c,ds) {
    const v=ds.map(d=>p.idx[c].get(d));
    return v.map(x=>100000*x/v[0]);
  }
  function simulate(p,b,ds,annual=false,staged=false) {
    const codes=weights(b), units=codes.map(()=>0);
    const payments=staged?12:1;
    let cash=100000,paid=0;
    const values=ds.map((d,i)=>{
      const q=codes.map(c=>p.idx[c].get(d));
      const invested=units.reduce((v,u,j)=>v+u*q[j],0);
      let amount=0;
      while(paid<payments && d>=shift(ds[0],paid)){
        amount+=100000/payments; paid++;
      }
      const reset=annual && i>0 && d.slice(0,4)!==ds[i-1].slice(0,4);
      for(let j=0;j<units.length;j++){
        const weight=b[codes[j]]/100;
        units[j]=reset ? (invested+amount)*weight/q[j] : units[j]+amount*weight/q[j];
      }
      cash-=amount;
      return cash+invested+amount;
    });
    return {values,paid,...metrics(ds,values)};
  }
  function etf(data,p,c,ds){
    const quotes=new Map(data.prices?.[c]||[]), nav=new Map(data.nav[c].map(r=>r.slice(0,2)));
    const days=ds.filter(d=>quotes.get(d)>0);
    if(days.length<2)return null;
    const a=days[0],b=days.at(-1),price=quotes.get(b)/quotes.get(a)-1,unit=nav.get(b)/nav.get(a)-1;
    return {start:a,end:b,price,unit,gap:price-unit,open:quotes.get(a)/nav.get(a)-1,close:quotes.get(b)/nav.get(b)-1};
  }
  // 固定在全共同区间末日。逐只检查周年日，再取合格成分的共同披露日。
  const horizons=[1,2,3,5,7,10];
  function portfolioPeriod(p,b,years){
    const codes=weights(b),end=p.common.at(-1);
    const retained=years?codes.filter(c=>{
      const dates=p.dates[c].filter(d=>d<=end && (!p.info[c].inception||d>=p.info[c].inception));
      return dates.length>1 && windowDates(dates,years).length>=2;
    }):codes;
    const excluded=codes.filter(c=>!retained.includes(c));
    const coverage=retained.reduce((s,c)=>s+b[c],0);
    const normalized=Object.fromEntries(retained.map(c=>[c,b[c]*100/coverage]));
    let dates=p.common;
    if(years){
      const joint=retained.length?p.dates[retained[0]].filter(d=>d<=end &&
        retained.every(c=>(!p.info[c].inception||d>=p.info[c].inception)&&p.idx[c].has(d))):[];
      dates=joint.length>1?windowDates(joint,years):[];
    }
    const m=dates.length>=2?simulate(p,years?normalized:b,dates):null;
    return {years,coverage,excluded,normalized,count:retained.length,weak:coverage<50-1e-10,m};
  }
  function fundPeriod(p,c,years){
    const ds=windowDates(p.common,years);
    return ds.length>=2?metrics(ds,single(p,c,ds)):null;
  }
  // 锚定组合最后共同净值日。各成分独立回溯，避免年轻基金缩短老基金的历史。
  function holdingReturn(p,code,years){
    const end=p.common.at(-1), inception=p.info[code].inception;
    const dates=p.dates[code].filter(d=>d<=end&&(!inception||d>=inception));
    const ds=dates.length>1?windowDates(dates,years):[];
    if(ds.length<2)return null;
    const nav=p.idx[code];
    return nav.get(end)/nav.get(ds[0])-1;
  }
  return {basketLimit,holdingReturn,weights,prepare,windowDates,metrics,single,simulate,etf,shift,horizons,portfolioPeriod,fundPeriod};
})();
if(typeof module!=='undefined') module.exports=Engine;
