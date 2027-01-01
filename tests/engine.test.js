// 浏览器引擎的边界测试。仅用隔离的数学样本进行验证。
const E=require('../site/engine.js'), assert=require('node:assert/strict');
assert.throws(()=>E.weights({'000001':99}));
assert.throws(()=>E.weights(Object.fromEntries(Array.from({length:16},(_,i)=>[String(100000+i),6.25]))));
assert.throws(()=>E.weights({'000001':110,'000002':-10}));
const b={'000001':50,'000002':50};
const data={funds:[{code:'000001',name:'甲'},{code:'000002',name:'乙'}],
 nav:{'000001':[['2021-01-01',1],['2021-06-01',1.4],['2022-01-01',2],['2023-01-01',1]],
      '000002':[['2021-01-01',1],['2022-01-01',1],['2023-01-01',.9,0]]},
 prices:{'000001':[['2021-01-01',1],['2023-01-01',1.2]]}};
const p=E.prepare(data,E.weights(b)), ds=p.common;
assert.equal(ds.length,3);
assert.equal(E.windowDates(ds,3).length,0);
assert.equal(E.windowDates(ds,1).length,2);
assert.equal(E.simulate(p,b,ds).final,100000);
assert.equal(E.simulate(p,b,ds,true).final,112500);
assert.equal(E.simulate(p,b,ds,false,true).paid,12);
assert.ok(Math.abs(E.etf(data,p,'000001',ds).gap-.2)<1e-8);
console.log('权重、上限、共同窗口、年限、复权、再平衡、定投和 ETF 差值测试通过');
