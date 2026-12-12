// Uses the compiled player, normal buttons and real pointer input. Its local Telegram service never contacts real players.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),vm=require('node:vm');
const {chromium}=require(process.env.DANCE_BROWSER_MODULE||'playwright');
const root=new URL(process.argv[2]||'http://127.0.0.1:8796/');
if(!['127.0.0.1','localhost'].includes(root.hostname))throw Error('Local acceptance only');
const dir=path.join(__dirname,'../unity/OwlSlope/Assets'),template=path.join(dir,'WebGLTemplates/MountainRace');
const map=vm.runInNewContext(['crate-data.js','crate-map.js'].map(f=>fs.readFileSync(path.join(template,f),'utf8')).join('\n')+'\n;CrateMap');
const first=Buffer.from(fs.readFileSync(path.join(dir,'Resources/Race/crate-course.txt'),'utf8').split(/\r?\n/)[0],'base64');
const evidence=path.join(__dirname,'../course-checks/crate-05a');
async function main(){
  const browser=await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try{
    fs.mkdirSync(evidence,{recursive:true});
    const page=await browser.newPage({viewport:{width:384,height:832},hasTouch:true});
    const state={marks:[],unlocked:1,fruit:0,feathers:0,giftFruit:340},errors=[],calls=[];
    page.on('pageerror',e=>errors.push(String(e)));
    await page.route('**/*',async r=>{
      const u=new URL(r.request().url());if(u.origin!==root.origin)return r.abort();
      if(u.pathname.endsWith('/telegram-web-app.js'))return r.fulfill({contentType:'text/javascript',body:"window.Telegram={WebApp:{initData:'test',initDataUnsafe:{user:{id:1103}},isVersionAtLeast:()=>false,onEvent(){},ready(){},expand(){}}};"});
      if(u.pathname.endsWith('/release.js'))return r.fulfill({contentType:'text/javascript',body:"window.mountainRelease={channel:'production',leaderboardEndpoint:'/crate-fixture'};"});
      if(u.pathname!=='/crate-fixture')return r.continue();
      const b=r.request().postDataJSON();calls.push(b.action);
      if(b.action==='leaderboard')return r.fulfill({json:{ok:true,season:'2026-11-30-release',rows:[],me:state}});
      if(b.action==='crateSync')for(const [slot,d] of b.moves){
        if(slot===-1){if(d===36000)state.unlocked=Math.max(state.unlocked,b.lap+1);continue;}
        const reward=map.collect(state.marks,b.lap,slot);
        state.fruit+=reward.fruit;state.feathers+=reward.feathers;state.giftFruit+=reward.fruit;
      }
      return r.fulfill({json:{ok:true,...state,ticket:'isolated'}});
    });
    await page.addInitScript(()=>{
      let handler,pick;window.contacts=[];
      Object.defineProperty(window,'onMountainState',{get:()=>handler,set:fn=>{handler=s=>{window.ride=s;fn(s);};}});
      Object.defineProperty(window,'onMountainCratePickup',{get:()=>pick,set:fn=>{pick=(slot,d)=>{window.contacts.push([slot,d]);fn(slot,d);};}});
    });
    const panel=async()=>{await page.locator('#crateEntry').tap();await page.waitForFunction(()=>document.querySelector('#crateGo')&&!document.querySelector('#crateGo').disabled);};
    async function menu(){await page.goto(root.href,{waitUntil:'commit'});await page.locator('#play').waitFor({timeout:180000});}
    async function go(){await page.locator('#crateGo').tap();await page.waitForFunction(()=>window.ride?.mode==='crate'&&ride.phase==='play'&&ride.metres>0,null,{timeout:45000});}
    async function pause(){
      await page.locator('#pause').tap();
      await page.waitForFunction(()=>ride.phase==='pause');
    }
    const inventory=()=>page.evaluate(()=>{
      const d=JSON.parse(localStorage.getItem('bsova_tg1103_unity_release_v2')).data;
      return {helmets:d.helmets,boost:d.boost,mag:d.mag};
    });
    async function pass(){
      const canvas=await page.locator('#slope').boundingBox();
      const x=canvas.x+canvas.width*.5,y=canvas.y+canvas.height*.52;
      await page.mouse.move(x,y);await page.mouse.down();
      const initial=await page.evaluate(()=>ride.riderLane);
      for(let i=0;i<5;i++){
        const d=first.readUInt16LE(i*6)/10,lane=first.readInt16LE(i*6+2)/100;
        await page.mouse.move(x+(lane-initial)*canvas.width/(27*.79),y);
        await page.waitForFunction(d=>ride.metres>d+1||ride.phase!=='play',d,{timeout:30000});
        if((await page.evaluate(()=>ride.phase))!=='play')break;
      }
      await page.mouse.up();
      if(await page.locator('#pause').isVisible()){
        await pause();
        assert.equal(await page.locator('#exitPaused').innerText(),'Завершить заезд');
      }
    }
    await menu();await page.locator('[data-hero="owl"]').tap();await panel();
    assert.match(await page.locator('#panelBody').innerText(),/340\s*\/\s*10/);
    await page.screenshot({path:path.join(evidence,'lap1.png')});
    await go();await pass();
    await page.waitForFunction(()=>window.contacts.length>0,null,{timeout:10000});
    const hits=await page.evaluate(()=>contacts.slice());
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('bsova_tg1103_unity_release_v2')).data.confirmedGift>340);
    assert.equal(state.giftFruit,340+hits.length);
    await menu();await page.locator('[data-hero="bear"]').tap();await panel();await go();await pass();
    const replay=await page.evaluate(()=>contacts.slice());
    assert(!replay.some(([s])=>hits.some(([old])=>old===s)),'collected fruit returned on the second drive');
    state.unlocked=2;await menu();await page.setViewportSize({width:320,height:565});await panel();
    assert.match(await page.locator('.crate-lap').innerText(),/Круг 2/);
    await page.screenshot({path:path.join(evidence,'lap2.png')});
    const bounds=await page.locator('#crateGo').boundingBox();assert(bounds.y>=0&&bounds.y+bounds.height<=565);
    await go();await page.waitForFunction(()=>ride.crateLap===2&&ride.scoreDistance>=2);
    await pause();
    const lap2=await page.evaluate(()=>[ride.metres,ride.scoreDistance,document.getElementById('pausedDist').textContent]);
    assert(lap2[0]>=36000&&lap2[1]<30&&lap2[2].includes(' · '+lap2[1]+' м'),'Paused distance must match the selected lap');
    assert.equal(await page.locator('#exitPaused').innerText(),'В меню');
    await page.locator('#exitPaused').tap();await page.locator('#play').waitFor();await panel();
    await page.getByRole('button',{name:'Предыдущий круг'}).tap();assert.match(await page.locator('.crate-lap').innerText(),/Круг 1/);
    for(let s=0;s<9;s++)for(let i=0;i<map.spots(1,s,false).length;i++)map.collect(state.marks,1,s*1000+i);
    state.fruit=3648;state.giftFruit=3988;
    await menu();await panel();await page.locator('#closePanel').tap();
    await page.locator('[data-panel="shop"]').tap();await page.locator('[data-product="supplies"]').tap();
    for(const id of ['helmets','helmets','boost','mag'])await page.locator('[data-buy="'+id+'"]').tap();
    await page.locator('#closePanel').tap();
    const stocked={helmets:2,boost:1,mag:1};
    assert.deepEqual(await inventory(),stocked);
    await panel();await page.getByRole('button',{name:'Предыдущий круг'}).tap();
    assert.equal(await page.locator('#crateGo').innerText(),'Тренировка');await go();
    for(let visit=0;visit<2;visit++){
      if(visit)await page.locator('#restartPaused').tap();
      await page.waitForFunction(()=>ride.phase==='play'&&ride.crateLap===1&&ride.scoreDistance>0);
      assert.equal(await page.evaluate(()=>ride.helmets),0,'training must not equip a purchased helmet');
      assert.deepEqual(await inventory(),stocked);
      await pause();
    }
    await page.locator('#exitPaused').tap();await page.locator('#play').waitFor();
    await panel();await go();
    assert.deepEqual(await page.evaluate(()=>[ride.crateLap,ride.helmets]),[2,1]);
    assert.deepEqual(await inventory(),{...stocked,helmets:1});
    await pause();await page.locator('#exitPaused').tap();await page.locator('#play').waitFor();
    await page.locator('#play').tap();await page.waitForFunction(()=>ride.mode==='normal'&&ride.phase==='play');
    assert.equal(await page.evaluate(()=>ride.helmets),1);
    assert.deepEqual(await inventory(),{...stocked,helmets:0});
    assert.deepEqual(errors,[]);assert(calls.includes('crateStart')&&calls.includes('crateSync'));
    console.log(JSON.stringify({version:fs.readFileSync(path.resolve(__dirname,'../docs/version.txt'),'utf8').trim(),hits,replay,viewport:'384x832 / 320x565',training:true}));
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
