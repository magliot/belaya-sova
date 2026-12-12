// Run a real player against an isolated Telegram host and billing fixture.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.DANCE_BROWSER_MODULE||'playwright');
const url=new URL(process.argv[2]||'http://127.0.0.1:8796/unity/');
assert(['localhost','127.0.0.1'].includes(url.hostname));
async function main(){
  const browser=await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try{
    const page=await browser.newPage({viewport:{width:384,height:832},hasTouch:true});
    const receipts=new Map(),calls=[],errors=[];
    let earnedFeathers=0,giftFruit=0,giftIssued=false,online=true;
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',async route=>{
      const request=route.request(),target=new URL(request.url());
      if(target.origin!==url.origin)return route.abort();
      if(target.pathname.endsWith('/race.js')){
        const script=fs.readFileSync(path.join('docs','unity-test','race.js'),'utf8'),marker='      await data;';
        assert(script.includes(marker));
        const observe="const send=player.SendMessage.bind(player);player.SendMessage=(o,m,...a)=>{const result=send(o,m,...a);if(m==='SetGiftCrate')window.crateDisplay=JSON.parse(a[0]);return result;};";
        return route.fulfill({contentType:'text/javascript',body:script.replace(marker,observe+'\n'+marker)});
      }
      if(target.pathname.endsWith('/release.js'))return route.fulfill({contentType:'text/javascript',body:
        "window.mountainRelease={channel:'production',leaderboardEndpoint:'/isolated-season'};"});
      if(target.pathname.endsWith('/telegram-web-app.js'))return route.fulfill({contentType:'text/javascript',body:
        "window.Telegram={WebApp:{initData:'fixture',initDataUnsafe:{user:{id:81}},isVersionAtLeast:()=>false,onEvent(){},ready(){},expand(){}}};"});
      if(target.pathname==='/isolated-season'){
        const b=request.postDataJSON();calls.push(b.action);
        if(b.action==='leaderboard')return online?route.fulfill({json:{ok:true,season:'2026-11-30-release',rows:[],me:{rank:1,giftFruit,giftIssued,verifiedFeathers:earnedFeathers}}}):route.abort();
        assert.equal(b.action,'bonusPass');assert(!('legacyFeathers' in b));assert.equal(b.season,'2026-11-30-release');
        if(!receipts.has(b.runId)){
          assert.equal(b.expectedUses,receipts.size);assert(receipts.size<2);
          receipts.set(b.runId,b.mode);
        }
        // Lose one response after recording the debit. Reopening must recover the same ticket.
        if(calls.filter(a=>a==='bonusPass').length===1)return route.abort();
        return route.fulfill({json:{ok:true,admitted:true,uses:receipts.size}});
      }
      return route.continue();
    });
    await page.addInitScript(()=>{
      const key='bsova_tg81_unity_release_v1';
      if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify({schema:1,uid:81,data:{hero:'owl',best:9210,coins:123,meet:{feathers:20},bonuses:['tubing','sled']}}));
      let handler;Object.defineProperty(window,'onMountainState',{get:()=>handler,set:fn=>{handler=s=>{window.ride=s;fn(s);};}});
    });
    const bonus=mode=>page.locator('#panelBody [data-mode="'+mode+'"]');
    const enter=()=>page.locator('[data-panel="bonuses"]').tap();
    const play=mode=>page.waitForFunction(m=>window.ride?.mode===m&&ride.phase==='play'&&ride.metres>=3,mode,{timeout:60000});
    async function reopen(){
      await page.reload({waitUntil:'commit'});await page.locator('#play').waitFor({timeout:180000});
    }
    const evidence=path.resolve('course-checks/mountain-race/30d-crate');
    fs.mkdirSync(evidence,{recursive:true});
    async function crate(value,frame,title){
      const label=new Intl.NumberFormat('ru-RU').format(value)+' шт.';
      await page.waitForFunction(([s,f,t])=>window.crateDisplay?.label===s&&crateDisplay.fill===f&&crateDisplay.visible&&
        document.querySelector('#giftCrate').textContent===t+' · '+s,[label,frame,title]);
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      assert.equal(await page.locator('#bank').innerText(),'0');
    }
    url.searchParams.set('reviewStage','8');url.searchParams.set('seed','1911');
    await page.goto(url.href,{waitUntil:'commit'});await page.locator('#play').waitFor({timeout:180000});
    assert.equal(await page.locator('#best').innerText(),'0');assert.equal(await page.locator('#bank').innerText(),'0');
    assert.equal(await page.locator('#review').count(),0);
    assert.equal(await page.evaluate(()=>typeof window.MountainMetrics),'undefined');
    await crate(0,0,'К подарку');
    await page.screenshot({path:path.join(evidence,'empty.png')});
    giftFruit=100;await reopen();await crate(100,1,'К подарку');
    giftFruit=333;await reopen();await crate(333,1,'К подарку');
    await page.screenshot({path:path.join(evidence,'menu-333.png')});
    await page.locator('[data-hero="bear"]').tap();
    await page.waitForFunction(()=>ride.hero==='bear');
    await page.screenshot({path:path.join(evidence,'bear-333.png')});
    giftFruit=5000;await reopen();await crate(5000,5,'К подарку');
    await page.screenshot({path:path.join(evidence,'menu-half.png')});
    online=false;await reopen();await crate(5000,5,'К подарку');
    online=true;giftFruit=9999;await reopen();await crate(9999,9,'К подарку');
    giftFruit=10030;await reopen();await crate(10030,10,'Ящик наполнен');
    await page.screenshot({path:path.join(evidence,'full.png')});
    giftIssued=true;await reopen();await crate(10030,10,'Подарок выдан');
    for(const size of [{width:320,height:565},{width:568,height:320},{width:384,height:832}]){
      await page.setViewportSize(size);
      await page.waitForFunction(size=>{
        const app=document.querySelector('#app').getBoundingClientRect();
        return Math.abs(app.height-size.height)<1&&Math.abs(app.width-size.width)<1;
      },size);
      for(const selector of ['#play','#crateEntry','.settings-key']){
        const rect=await page.locator(selector).boundingBox();
        assert(rect&&rect.x>=0&&rect.x+rect.width<=size.width&&rect.y>=0&&rect.y+rect.height<=size.height,selector+' outside '+JSON.stringify(size)+': '+JSON.stringify(rect));
      }
      const readable=await page.locator('#play').evaluate(async button=>{
        await document.fonts.ready;
        const label=document.createRange();
        label.selectNodeContents(button.firstChild);
        const text=label.getBoundingClientRect(),box=button.getBoundingClientRect();
        const arrow=button.querySelector('span').getBoundingClientRect();
        return text.left>=box.left&&text.right<=box.right&&
          (!arrow.width||(arrow.left>=text.right-.5&&arrow.right<=box.right));
      });
      assert(readable,'Start label overlaps arrow or spills into crate button at '+JSON.stringify(size));
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      await page.screenshot({path:path.join(evidence,'menu-'+size.width+'.png')});
    }
    await page.locator('[data-panel="collection"]').tap();
    assert.deepEqual(await page.locator('.word-route').allTextContents(),['Круг 1 · 6 км от начала круга · Лесная тропа','Круг 2 · 6,5 км от начала круга · Лесная тропа','Круг 3 · 13 км от начала круга · Сноупарк']);
    assert.equal(await page.evaluate(()=>crateDisplay.visible),false);
    await page.screenshot({path:path.join(evidence,'collection.png')});
    await page.locator('#closePanel').tap();
    await page.locator('[data-panel="settings"]').tap();
    const settings=await page.locator('#panelBody').innerText();
    for(const name of ['Графика','Чувствительность','Как играть'])assert(settings.includes(name));
    assert.doesNotMatch(settings,/Осмотр трассы|Лист моделей|Замеры|Номер трассы/);
    await page.locator('#closePanel').tap();await enter();
    assert(await bonus('tubing').isDisabled());assert(await bonus('sled').isDisabled());
    await page.locator('#closePanel').tap();
    // Simulate a later visit after two packs of ten feathers earned in the release season.
    earnedFeathers=20;
    await page.locator('[data-panel="top"]').first().tap();
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('bsova_tg81_unity_release_v2'))?.data?.verifiedFeathers===20);
    await page.locator('#closePanel').tap();
    await enter();await bonus('tubing').tap();
    await page.waitForFunction(()=>document.querySelector('#panelBody')?.innerText.includes('Повтори вход'),null,{timeout:35000});
    await page.reload({waitUntil:'commit'});await page.locator('#play').waitFor({timeout:180000});await enter();
    assert(await bonus('sled').isDisabled());await bonus('tubing').tap();await play('tubing');
    assert.equal(receipts.size,1);
    await page.locator('#pause').tap();await page.locator('#resume').tap();await play('tubing');
    assert.equal(receipts.size,1);
    await page.locator('#pause').tap();await page.locator('#exitPaused').tap();
    if(await page.locator('#exitResult').isVisible())await page.locator('#exitResult').tap();
    await page.locator('#play').waitFor();await enter();await bonus('sled').tap();await play('sled');
    await page.locator('#pause').tap();await page.locator('#restartPaused').tap();
    await bonus('tubing').waitFor();assert(await bonus('tubing').isDisabled());assert(await bonus('sled').isDisabled());
    assert.deepEqual([...receipts.values()],['tubing','sled']);assert(!calls.includes('submit'));assert.deepEqual(errors,[]);
    console.log('RELEASE WEB PASS · grounded crate 0, 100, 333, 5000, offline 5000, 9999, 10030, issued; words on laps 1/2/3; 20 new feathers → 10 → 0, lost receipt recovered');
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
