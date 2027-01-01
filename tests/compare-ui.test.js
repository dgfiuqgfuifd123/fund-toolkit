// 使用隔离的模拟 DOM 验证结果标签与卡片，不使用真实行情。
const vm=require('node:vm'), fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
class Element {
  constructor(){this.children=[];this.style={};this.attrs={};this.value='';this.hidden=false;this.width=1500}
  append(...items){this.children.push(...items)}
  replaceChildren(...items){this.children=items}
  add(item){this.children.push(item)}
  setAttribute(k,v){this.attrs[k]=v}
  getContext(){return new Proxy({}, {get:()=>()=>{},set:()=>true})}
  focus(){}
}
const elements=new Map();
const get=id=>{if(!elements.has(id))elements.set(id,new Element());return elements.get(id)};
const fixture={generated:'2025-01-01',funds:[{code:'000001',name:'甲'},{code:'000002',name:'乙'}],
  nav:{'000001':[['2021-01-01',1],['2022-01-01',1.1],['2023-01-01',1.2]],
       '000002':[['2021-01-01',1],['2022-01-01',1],['2023-01-01',1.1]]}};
get('embedded').textContent=JSON.stringify(fixture);
const context=vm.createContext({document:{getElementById:get,createElement:()=>new Element()},
  Option:class {},localStorage:{getItem:()=>null,setItem:()=>{}},localPresets:{},console,Date});
for(const file of ['site/engine.js','site/compare.js'])
  vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),context);
vm.runInContext("load({'000001':50,'000002':50},'测试');run()",context);
assert.equal(get('comboCards').children.length,1);
assert.equal(get('fundCards').children.length,2);
assert.equal(get('methodCards').children.length,4);
assert.equal(get('panel-combo').hidden,false);
get('tab-funds').onclick();
assert.equal(get('panel-funds').hidden,false);
assert.equal(get('panel-combo').hidden,true);
get('tab-methods').onclick();
assert.equal(get('panel-methods').hidden,false);
get('period').value='5';get('period').onchange();
assert.equal(get('plot').hidden,true);
vm.runInContext(`
  presets={'B 四类等权':{'000001':100},'C 目标配置':{'000002':100}};
  saved={'测试2':{'000001':50,'000002':50}};
  for(const [type,name] of [['saved','测试2'],['template','B 四类等权'],['template','C 目标配置']]){
    const input=pickBox(type,name).children[0];input.checked=true;input.onchange();
  }
  $('period').value='0';run(true);
`,context);
assert.equal(get('comboCards').children.length,3);
assert.equal(get('plotLegend').children.length,3);
const table=get('comboCards').children[0].children[1];
assert.equal(table.children.length,6);
assert.equal(table.children[5].children[1].textContent,'');
vm.runInContext(`
  for(let i=0;i<3;i++){const input=pickBox('saved','额外'+i).children[0];input.checked=true;input.onchange();}
`,context);
assert.equal(vm.runInContext('selected.size',context),5);
console.log('标签、勾选上限、共同区间及年限留空测试通过');
