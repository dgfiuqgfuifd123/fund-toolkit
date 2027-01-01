// 隔离的数学样本验证成立日、跨组合共同末日和分期覆盖率。
const E=require('../site/engine.js'), assert=require('node:assert/strict');
const old='000001',other='000002',young='000003';
const d={funds:[old,other,young].map(code=>({code,name:code,inception:code===young?'2024-06-01':'2019-01-01'})),nav:{}};
const days=['2019-01-01','2020-01-01','2021-01-01','2022-01-01','2023-01-01','2024-01-01','2024-06-01','2025-01-01','2026-01-01'];
d.nav[old]=days.map((date,i)=>[date,i===6?0.6:1]);
d.nav[other]=days.map((date,i)=>[date,i===8?2:1]);
d.nav[young]=days.slice(6).map(date=>[date,1]);
const p=E.prepare(d,[old,other,young]);
const weights={[old]:10,[other]:30,[young]:60};
const row=E.portfolioPeriod(p,weights,3);
assert.equal(row.count,2);assert.equal(row.coverage,40);assert.ok(row.weak);
assert.deepEqual(row.excluded,[young]);assert.deepEqual(row.normalized,{[old]:25,[other]:75});
assert.equal(row.m.start,'2023-01-01');assert.equal(row.m.final,175000);
assert.ok(Math.abs(row.m.dd+.1)<1e-9);
assert.equal(E.portfolioPeriod(p,weights,0).m.start,'2024-06-01');
assert.equal(E.portfolioPeriod(p,{[old]:50,[young]:50},3).weak,false);
assert.equal(E.portfolioPeriod(p,weights,10).m,null);
assert.equal(E.portfolioPeriod(p,weights,7).m.start,'2019-01-01');
assert.equal(E.fundPeriod(E.prepare(d,[young]),young,3),null);
assert.equal(E.portfolioPeriod(p,weights,1).coverage,100);
assert.equal(E.portfolioPeriod(p,{[old]:100},3).m.start,'2023-01-01');
console.log('覆盖率、权重归一化、单只留空、回撤和期限边界通过');

// 同一组合的老基金仍可看三年累计收益，年轻基金须留空。
assert.equal(E.holdingReturn(p,other,3),1);
assert.equal(E.holdingReturn(p,young,3),null);
assert.equal(E.holdingReturn(p,young,1),0);
assert.equal(E.holdingReturn(p,old,5),0);
const q=E.prepare({funds:d.funds,nav:{...d.nav,[other]:[...d.nav[other],['2026-01-02',3]]}},[other,young]);
assert.equal(E.holdingReturn(q,other,3),1);
assert.equal(E.holdingReturn(q,other,2),1);
assert.equal(E.basketLimit,15);
console.log('持仓累计收益、共同截止日和历史不足测试通过');
