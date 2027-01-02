// 手机宽度的独立浏览器测试。使用公开快照，强制按需补齐 006373。
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'../site');
const market=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
delete market.nav['006373'];
const server=http.createServer((req,res)=>{
  if(req.url==='/api/market'||req.url==='/api/monitor'){
    res.setHeader('Content-Type','application/json');
    return res.end(JSON.stringify(req.url==='/api/market'?market:{purchase:market.purchase}));
  }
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
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||undefined});
  try{
    const page=await browser.newPage({viewport:{width:375,height:812}});
    const errors=[];
    page.on('pageerror',e=>{console.error(e);errors.push(e.message)});

    const url='http://127.0.0.1:'+server.address().port;
    const button=name=>page.getByRole('button',{name,exact:true});
    const check=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    // 检查实际渲染颜色，透明背景向上追溯到实体底色。
    async function checkTheme(label){
      for(const width of [1440,375]){
        await page.setViewportSize({width,height:width===375?812:920});
        await check();
        const result=await page.evaluate(async()=>{
          await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
          const style=el=>getComputedStyle(el);
          const luminance=color=>{
            const c=color.match(/[0-9.]+/g).slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
            return c[0]*.2126+c[1]*.7152+c[2]*.0722;
          };
          let minimum=Infinity,weakest='',count=0;
          function measure(el,ink,base){
            const a=luminance(ink),b=luminance(base);
            const ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
            count++;
            if(ratio<minimum){minimum=ratio;weakest=[el.tagName,el.className,ink,base].join(' ')}
          }
          for(const el of document.querySelectorAll('body *')){
            if(!el.getClientRects().length)continue;
            if(el.matches('canvas')){
              const ctx=el.getContext('2d');
              if(ctx.getImageData(0,0,1,1).data.some(v=>v!==255))throw Error('图表非白底');
              for(const color of plotColors){const rgb=color.slice(1).match(/../g).map(v=>parseInt(v,16));measure(el,'rgb('+rgb.join(',')+')','rgb(255,255,255)')}
            }
            if(!el.matches('input,select')&&![...el.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()))continue;
            let parent=el;
            while(parent.parentElement&&style(parent).backgroundColor==='rgba(0, 0, 0, 0)')parent=parent.parentElement;
            const bg=style(parent).backgroundColor;
            measure(el,style(el).color,bg);
            if(el.placeholder)measure(el,getComputedStyle(el,'::placeholder').color,bg);
          }
          return {minimum,weakest,count,background:style(document.body).backgroundColor};
        });
        assert.equal(result.background,'rgb(247, 248, 246)');
        assert.ok(result.count>5&&result.minimum>=4.5,JSON.stringify(result));
        console.log('浅色检查',label,width,result.count,'最低对比度',result.minimum.toFixed(2));
      }
    }
    await page.goto(url+'/index.html');
    await page.locator('.fundRow').first().waitFor();
    await checkTheme('基金搜索');
    for(const code of ['006373','000216']){
      await page.locator('#query').fill(code);
      await page.locator('.fundRow').filter({hasText:code}).first().click();
      await page.locator('.latest b').waitFor({timeout:50000});
      assert.equal(await page.locator('.periodTable tr').count(),7);
      console.log(code,await page.locator('.latest').innerText(),await page.locator('article p').nth(1).innerText());
      if(code==='006373'){
        await checkTheme('基金详情');
        console.log('详情元数据',await page.locator('article p').first().innerText());
        assert.ok(market.subscriptions?.[code]?.[0]);
        assert.ok((await page.locator('article p').nth(1).innerText()).includes(market.subscriptions[code][0]));
      }
      for(const n of ['近1月','近3月','近6月','近1年','近3年','成立以来']){
        await button(n).click();assert.equal(await button(n).getAttribute('aria-pressed'),'true');
      }
      await button('加入自选').click();await check();
      await page.getByRole('link',{name:'基金搜索'}).click();
    }
    await page.getByRole('link',{name:'自选',exact:true}).click();
    await page.reload();
    await page.locator('.watchHead').waitFor();await checkTheme('自选');
    for(const c of ['006373','000216'])await page.getByLabel('选择 '+c).check();
    await button('等权生成篮子并回测').click();
    await page.locator('#output').waitFor({timeout:60000});
    assert.equal(await page.locator('#members input').first().inputValue(),'50');
    assert.equal(await page.getByRole('tab').count(),0);
    await check();
    await page.locator('#name').fill('测试2');await button('保存').click();
    await page.locator('#basketSearch').fill('测试2');
    assert.equal(await page.locator('.templateRow:visible').count(),1);
    assert.match(await page.locator('#basketSearchStatus').innerText(),/找到 1 个/);
    await page.locator('#basketSearch').fill('');
    const B=page.locator('#presets .templateRow').filter({hasText:'B 四类等权'});
    await B.getByText('删除').click();await page.getByRole('dialog').waitFor();
    await checkTheme('确认弹窗');
    await button('取消').click();assert.ok(await B.isVisible());
    await B.getByText('删除').click();await button('确认').click();
    await B.waitFor({state:'detached'});await page.reload();
    await button('恢复预置模板').click();await B.waitFor();
    await page.locator('#watchPicker summary').click();
    for(const c of ['006373','000216'])await page.locator('#watchOptions input[value="'+c+'"]').check();
    await button('加入篮子').click();assert.equal(await page.locator('#members input').count(),2);
    for(const name of ['测试2','B 四类等权','C 目标配置'])await page.getByLabel('勾选比较 '+name).check();
    await button('同窗口比较（3 / 5）').click();
    await page.locator('#output').waitFor({timeout:120000});
    assert.equal(await page.locator('#comboCards .fairCard').count(),3);
    assert.equal(await page.locator('.coverage').count(),21);
    assert.equal(await page.locator('#plotLegend > span').count(),3);
    assert.match(await page.locator('#conclusion').innerText(),/年化最高.*回撤最小.*夏普最高/);
    const heights=await page.evaluate(()=>['plot','conclusion','comboCards','holdings'].map(id=>document.getElementById(id).getBoundingClientRect().top));
    assert.ok(heights[0]<heights[1]&&heights[1]<heights[2]&&heights[2]<heights[3]);
    assert.ok((await page.locator('#comboCards th').allTextContents()).includes('性价比'));
    assert.ok(await page.locator('.navStamp, #navStamp').innerText());
    console.log(await page.locator('#range').innerText(),await page.locator('#conclusion').innerText());
    console.log(await page.locator('.fairCard').last().innerText());
    await check();
    await checkTheme('组合回测与持仓分析');
    const imagePromise=page.waitForEvent('download');
    await button('导出 PNG').click();
    const png=fs.readFileSync(await (await imagePromise).path());
    assert.equal(png.readUInt32BE(16),1500);assert.equal(png.readUInt32BE(20),800);
    const groups=page.locator('.holdGroup');
    assert.deepEqual(await groups.locator('h4').allTextContents(),['测试2','B 四类等权','C 目标配置']);
    assert.equal(await groups.nth(0).locator('a.holdRow').count(),2);
    assert.equal(await groups.nth(1).locator('a.holdRow').count(),4);
    assert.equal(await groups.nth(2).locator('a.holdRow').count(),11);
    const fund=groups.first().locator('[data-code="006373"]');
    assert.match(await fund.innerText(),/50%/);
    assert.equal(await button('近3年').getAttribute('aria-pressed'),'true');
    console.log('持仓分析默认近3年',await fund.innerText());
    const young=groups.last().locator('[data-code="020712"] .holdReturn');
    const end=(await page.locator('#range').innerText()).split(' 至 ')[1].slice(0,10);
    const inception=market.funds.find(f=>f.code==='020712').inception;
    if(inception && inception>end.replace(/^([0-9]{4})/,y=>String(+y-3))){
      assert.match(await young.innerText(),/—.*成立/s);
    }
    for(const y of [1,2,3,5]){
      await button('近'+y+'年').click();
      for(const heading of await groups.locator('.holdHeading').allTextContents())assert.ok(heading.includes('近'+y+'年收益率'));
      await check();
    }
    await fund.click();
    await page.waitForURL('**/monitor.html#fund/006373');
    await page.locator('.latest b').waitFor();
    console.log('持仓分组、区间切换及基金详情跳转通过');
    // 仅在临时浏览器内构造容量边界，不为测试批量请求外部行情。
    await page.route('https://fund.eastmoney.com/**',route=>route.abort());
    await page.evaluate(()=>{
      const list=data.funds.map(f=>f.code).filter(c=>c!=='006373'&&c!=='000216').slice(0,99);
      localStorage.setItem(watchKey,JSON.stringify(list));route();
    });
    await button('加入自选').click();
    assert.equal(await page.evaluate(()=>watchCodes().length),100);
    await page.goto(url+'/monitor.html#fund/000216');
    await button('加入自选').click();
    assert.match(await page.locator('#message').innerText(),/最多添加 100 只/);
    assert.equal(await page.evaluate(()=>watchCodes().length),100);
    await page.getByRole('link',{name:'自选',exact:true}).click();
    await page.locator('.watchHead').waitFor();
    assert.equal(await page.locator('.watchRow').count(),100);
    const pick=async selector=>page.locator(selector).evaluateAll(nodes=>nodes.slice(0,16).forEach(n=>n.click()));
    await pick('.watchRow input');
    assert.equal(await page.locator('.watchRow input:checked').count(),16);
    assert.match(await page.locator('.watchHead').innerText(),/最多选 15 只/);
    assert.ok(await button('等权生成篮子并回测').isDisabled());
    await page.locator('.watchRow input').first().evaluate(n=>n.click());
    assert.ok(await button('等权生成篮子并回测').isEnabled());
    await page.goto(url+'/compare.html');
    await page.locator('#presets .templateRow').first().waitFor();
    await page.locator('#watchPicker summary').click();
    await page.locator('#watchOptions input').first().waitFor();
    await pick('#watchOptions input');
    assert.match(await page.locator('#pickHint').innerText(),/最多选 15 只/);
    assert.equal(await page.locator('#watchOptions input:checked').count(),16);
    assert.ok(await button('加入篮子').isDisabled());
    await page.locator('#watchOptions input').first().evaluate(n=>n.click());
    await button('加入篮子').click();
    assert.equal(await page.locator('#members input').count(),15);
    console.log('自选100只、第101只提示、勾选16只不截断、取消至15只后加入均通过');
    await page.goto(url+'/monitor.html');
    await page.getByRole('heading',{name:'申购限额监控'}).waitFor();
    assert.doesNotMatch(await page.locator('body').innerText(),/溢价/);
    await checkTheme('申购限额');
    // 只读取本地首页模板，不提供或访问任何个人金额文件。
    await page.route(url+'/local-preview',route=>route.fulfill({contentType:'text/html',body:fs.readFileSync(path.resolve(root,'../local/index.html'),'utf8')}));
    await page.route(url+'/api/portfolio',route=>route.fulfill({json:{error:'未配置持仓'}}));
    await page.goto(url+'/local-preview');
    await page.getByText('持仓尚未配置').waitFor();await checkTheme('本地首页');
    await page.goto(url+'/rebalance.html');
    await page.waitForFunction(()=>!document.getElementById('pasteHold').disabled);
    await page.getByRole('button',{name:'文字导入持仓'}).click();
    await page.locator('dialog[open] textarea').fill('006373 100.4、008706 200.2、017641 300.4');
    await page.getByRole('button',{name:'预览清单'}).click();
    await page.getByRole('button',{name:'确认替换持仓'}).click();
    await page.getByRole('button',{name:'文字导入目标'}).click();
    await page.locator('dialog[open] textarea').fill('006373 50% 008706 50%');
    await page.getByRole('button',{name:'预览清单'}).click();
    await page.getByRole('button',{name:'确认导入'}).click();
    await page.setViewportSize({width:375,height:812});await check();
    assert.match(await page.locator('#summary').innerText(),/总资产 601 元/);
    await page.reload();await page.waitForFunction(()=>!document.getElementById('pasteHold').disabled);await check();
    assert.equal(await page.locator('#holdRows input').count(),3);
    console.log('移动端调仓卡片、取整汇总和刷新保存通过');
    assert.deepEqual(errors,[]);
    console.log('自选双向联动、模板恢复、三组合、卡片顺序、申购监控与手机宽度通过');
  }finally{await browser.close();server.close()}
})().catch(err=>{console.error(err);server.close();process.exitCode=1});
