// 在真实 Chromium 中验证跨域历史净值读取，不保存或上传篮子。
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'../site');
const server=http.createServer((req,res)=>{
  const file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
  if(!file.startsWith(root+path.sep)){res.writeHead(404).end();return}
  fs.readFile(file,(err,body)=>{
    if(err){res.writeHead(404).end();return}
    res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json'})[path.extname(file)]||'text/plain');
    res.end(body);
  });
});
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage();
    await page.goto('http://127.0.0.1:'+server.address().port+'/compare.html');
    for(const code of ['006373','000216']){
      const result=await page.evaluate(async code=>{
        const rows=await loadRemoteNav(code);
        return {count:rows.length,last:rows.at(-1)};
      },code);
      assert.ok(result.count>2&&result.last[1]>0);
      console.log(code,JSON.stringify(result));
    }
    const result=await page.evaluate(async()=>{
      const codes=['006373','000216'];
      data={funds:codes.map(code=>({code,name:code,type:''})),nav:{},generated:'测试'};
      presets={};setup();
      load({'006373':50,'000216':50},'等权验证');
      await run();
      return {visible:!document.getElementById('output').hidden,
        cards:document.getElementById('comboCards').children.length,
        funds:document.getElementById('fundCards').children.length};
    });
    assert.deepEqual(result,{visible:true,cards:1,funds:2});
    console.log('006373 + 000216 各 50% 页面回测通过');
  }finally{await browser.close();server.close()}
})().catch(err=>{console.error(err);server.close();process.exitCode=1});
