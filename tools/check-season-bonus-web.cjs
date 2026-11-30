// Run a real player against an isolated Telegram host and billing fixture.
const assert=require('node:assert/strict');
const {chromium}=require(process.env.DANCE_BROWSER_MODULE||'playwright');
const url=new URL(process.argv[2]||'http://127.0.0.1:8796/unity/');
assert(['localhost','127.0.0.1'].includes(url.hostname));
async function main(){
  const browser=await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try{
    const page=await browser.newPage({viewport:{width:384,height:832},hasTouch:true});
    const receipts=new Map(),calls=[],errors=[];
    let earnedFeathers=0;
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',async route=>{
      const request=route.request(),target=new URL(request.url());
      if(target.origin!==url.origin)return route.abort();
      if(target.pathname.endsWith('/release.js'))return route.fulfill({contentType:'text/javascript',body:
        "window.mountainRelease={channel:'production',leaderboardEndpoint:'/isolated-season'};"});
      if(target.pathname.endsWith('/telegram-web-app.js'))return route.fulfill({contentType:'text/javascript',body:
        "window.Telegram={WebApp:{initData:'fixture',initDataUnsafe:{user:{id:81}},isVersionAtLeast:()=>false,onEvent(){},ready(){},expand(){}}};"});
      if(target.pathname==='/isolated-season'){
        const b=request.postDataJSON();calls.push(b.action);
        if(b.action==='leaderboard')return route.fulfill({json:{ok:true,season:'2026-11-30-release',rows:[],me:{verifiedFeathers:earnedFeathers}}});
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
    url.searchParams.set('reviewStage','8');url.searchParams.set('seed','1911');
    await page.goto(url.href,{waitUntil:'commit'});await page.locator('#play').waitFor({timeout:180000});
    assert.equal(await page.locator('#best').innerText(),'0');assert.equal(await page.locator('#bank').innerText(),'0');
    assert.equal(await page.locator('#review').count(),0);
    assert.equal(await page.evaluate(()=>typeof window.MountainMetrics),'undefined');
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
    console.log('RELEASE WEB PASS · old wallet and unlocks reset, settings clean, diagnostics absent; 20 new feathers → 10 → 0, lost receipt recovered, pause/resume free, third start locked');
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
