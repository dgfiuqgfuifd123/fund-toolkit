// 使用虚构金额测试调仓计算，不保存个人持仓。
const assert=require('node:assert/strict');
const {parseHoldings,calculateRebalance}=require('../site/rebalance.js');
assert.deepEqual(parseHoldings('000001 100、000002 200'),{'000001':100,'000002':200});
assert.throws(()=>parseHoldings('000001 100 000001 200'));
const r=calculateRebalance({'000001':100,'000002':200},{'000001':50,'000003':50},{
 '000001':['限额申购',20],'000003':['暂停申购',0]
});
assert.equal(r.sum,300);assert.equal(r.buy,200);assert.equal(r.sell,200);
assert.equal(r.rows.find(x=>x.code==='000001').days,3);
assert.equal(r.rows.find(x=>x.code==='000002').tag,'清仓');
assert.equal(r.rows.find(x=>x.code==='000003').tag,'新建仓');
assert.equal(r.rows.find(x=>x.code==='000003').paused,true);
assert.equal(calculateRebalance({'000001':100},{'000002':100},{}).rows[1].days,null);
assert.throws(()=>calculateRebalance({'000001':0},{'000001':100},{}));
console.log('调仓金额、清仓、新建仓、限额天数及未知限额测试通过');

const rounded=calculateRebalance({'000001':100.4,'000002':100.4,'000003':100.4},{'000004':100},{});
assert.equal(rounded.sell,rounded.rows.filter(r=>r.change<0).reduce((a,r)=>a-r.change,0));
assert.equal(rounded.buy,rounded.rows.filter(r=>r.change>0).reduce((a,r)=>a+r.change,0));

for(const h of [
 {'000001':100.4,'000002':100.4,'000003':100.4},
 {'000001':9213.5,'000002':8253.2,'000003':1103.3},
 {'000001':1,'000002':2,'000003':3}
]){
 const r=calculateRebalance(h,{'000001':33.33,'000002':33.33,'000004':33.34},{});
 assert.equal(r.rows.reduce((a,x)=>a+x.amount,0),r.sum);
 assert.equal(r.rows.reduce((a,x)=>a+x.desired,0),r.sum);
 assert.equal(r.buy,r.sell);
}
