// Run the WebGL input bridge in a real browser, without loading a player or reaching a leaderboard.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.DANCE_BROWSER_MODULE||'playwright');
const template=path.resolve(__dirname,'../unity/OwlSlope/Assets/WebGLTemplates/MountainRace');

async function main(){
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage({viewport:{width:400,height:800},hasTouch:true});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',route=>route.abort());
    const html=fs.readFileSync(path.join(template,'index.html'),'utf8');
    await page.setContent(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>|<link\b[^>]*>/g,''));
    await page.addStyleTag({content:'body{margin:0} #slope{display:block;width:100vw;height:100vh;touch-action:none}'});
    await page.evaluate(()=>{
      window.mountainRelease={channel:'test'};
      window.hostEvents={};
      window.Telegram={WebApp:{initData:'fixture',isVersionAtLeast:()=>false,ready(){},expand(){},
        onEvent(name,fn){hostEvents[name]=fn;}}};
      window.calls=[];
      window.createUnityInstance=async()=>{
        const state={hero:'owl',mode:'normal',stageLength:4000,metres:0,stage:0,score:0,coins:0,helmets:0,air:true};
        const emit=phase=>window.onMountainState({...state,phase});
        emit('menu');
        return {SendMessage(target,method,value){
          if(method==='StartRace'){Object.assign(state,JSON.parse(value));emit('play');}
          else if(method==='PauseRide')emit('pause');
          else if(method==='ResumeRide')emit('play');
          else if(/Steer|Tap/.test(method))calls.push(value===undefined?method:method+' '+value);
        }};
      };
    });
    for(const source of ['save','equipment','crate-data','crate-map','crate-race','race']){
      await page.addScriptTag({path:path.join(template,source+'.js')});
    }
    await page.evaluate(async()=>{
      await MountainShell.boot({loader:'data:text/javascript,void(0)'});
      document.getElementById('play').click();
    });
    // Native capture and browser release, including a correction back to the original X.
    await page.mouse.move(160,400);await page.mouse.down();
    await page.mouse.move(180,400);await page.mouse.move(160,400);await page.mouse.up();
    assert.deepEqual(await page.evaluate(()=>calls.splice(0)),['BeginTap 0','BeginSteer','DragSteer 0.05','DragSteer 0','ReleaseSteer']);
    const cases=await page.evaluate(async()=>{
      const canvas=document.getElementById('slope'),capture=new Set(),results={};
      // Synthetic pointer IDs let us reproduce lost capture and interleaved touch streams.
      canvas.setPointerCapture=id=>capture.add(id);
      canvas.hasPointerCapture=id=>capture.has(id);
      canvas.releasePointerCapture=id=>capture.delete(id);
      function send(type,id,x=100,y=400,history){
        const e=new PointerEvent(type,{pointerId:id,pointerType:'touch',clientX:x,clientY:y,button:0});
        if(history)e.getCoalescedEvents=()=>history;
        canvas.dispatchEvent(e);
        if(type!=='pointerdown'&&type!=='pointermove')capture.delete(id);
      }
      const down=id=>send('pointerdown',id),up=id=>send('pointerup',id);
      const move=(id,x)=>send('pointermove',id,x);
      const finish=name=>{results[name]=calls.splice(0);};
      const hold=()=>new Promise(resolve=>setTimeout(resolve,185));
      down(1);move(1,104);up(1);finish('jitter');
      down(1);move(1,105);move(1,101);move(1,100);await hold();up(1);finish('shortDrag');
      down(1);send('pointerup',1,106);finish('releaseOnly');
      down(1);send('pointermove',1,100,400,[{clientX:114,clientY:400}]);up(1);finish('coalesced');
      down(2);send('pointermove',2,101,420);up(2);finish('vertical');
      down(1);move(1,140);down(2);move(2,118);up(2);move(1,80);up(1);finish('twoFingers');
      down(1);down(2);move(2,120);up(2);up(1);finish('secondSwipe');
      down(1);down(2);send('pointercancel',2);move(1,140);up(1);finish('cancelSecond');
      down(1);move(1,60);up(1);down(2);up(2);down(3);move(3,124);up(3);finish('regrip');
      down(1);move(1,120);down(1);up(1);finish('reusedId');
      down(1);await hold();send('pointercancel',1);finish('hold');
      for(const event of ['pointercancel','lostpointercapture']){
        down(1);move(1,140);send(event,1);move(1,180);up(1);down(1);up(1);finish(event);
      }
      for(const event of ['pause','blur','deactivated','pagehide','visibilitychange']){
        down(1);down(2);
        if(event==='pause')document.getElementById('pause').click();
        else if(event==='deactivated')hostEvents.deactivated();
        else if(event==='visibilitychange'){
          Object.defineProperty(document,'hidden',{value:true,configurable:true});
          document.dispatchEvent(new Event(event));
          delete document.hidden;document.dispatchEvent(new Event(event));
        }
        else window.dispatchEvent(new Event(event));
        if(capture.size)throw Error('Pointers retained after '+event);
        document.getElementById('resume').click();
        await hold();move(1,120);up(2);up(1);down(1);up(1);finish(event);
      }
      return results;
    });
    const start=['BeginTap 0','BeginSteer'],release='ReleaseSteer',tap=[...start,'EndTap 0',release];
    assert.deepEqual(cases.jitter,tap);
    assert.deepEqual(cases.shortDrag,[...start,'DragSteer 0.0125','DragSteer 0.0025','DragSteer 0',release]);
    assert.deepEqual(cases.releaseOnly,[...start,release]);
    assert.deepEqual(cases.coalesced,[...start,'DragSteer 0',release]);
    assert.deepEqual(cases.vertical,[...start,release]);
    assert.deepEqual(cases.twoFingers,[...start,'DragSteer 0.1','BeginTap 1','EndTap 1','DragSteer -0.05',release]);
    assert.deepEqual(cases.secondSwipe,[...start,'BeginTap 1',release]);
    assert.deepEqual(cases.cancelSecond,[...start,'BeginTap 1','DragSteer 0.1',release]);
    assert.deepEqual(cases.regrip,[...start,'DragSteer -0.1',release,...tap,...start,'DragSteer 0.06',release]);
    assert.deepEqual(cases.reusedId,[...start,'DragSteer 0.05',release,...tap]);
    assert.deepEqual(cases.hold,[...start,'HoldAirTap 0',release]);
    for(const event of ['pointercancel','lostpointercapture'])assert.deepEqual(cases[event],[...start,'DragSteer 0.1',release,...tap],event);
    for(const event of ['pause','blur','deactivated','pagehide','visibilitychange'])assert.deepEqual(cases[event],[...start,'BeginTap 1',release,...tap],event);
    assert.deepEqual(errors,[]);
    console.log('PASS native steering, tap jitter, small corrections, coalesced swipes, second finger, regrip, hold, cancellation and pause/resume.');
  }finally{await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
