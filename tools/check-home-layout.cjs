// Check the packaged WebGL home screen with the Telegram insets applied by its SDK.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require(process.env.DANCE_BROWSER_MODULE||'playwright');
const url=new URL(process.argv[2]||'http://127.0.0.1:8799/unity/');
assert(['localhost','127.0.0.1'].includes(url.hostname),'Use a local game server');
const output=path.resolve(__dirname,'../course-checks/home-layout');
const screens=[
  // width, height, Telegram top, system bottom, left/right in landscape
  [320,460,0,0], [320,565,69,20], [384,832,68,24], [390,844,98,34],
  [430,932,102,34], [768,1024,64,24], [568,320,24,0], [844,390,24,22,44]
];

async function resize(page,[width,height,top,bottom,side=0]){
  await page.setViewportSize({width,height});
  await page.evaluate(async ({top,bottom,side})=>{
    const style=document.documentElement.style;
    style.setProperty('--tg-content-safe-area-inset-top',top+'px');
    style.setProperty('--tg-safe-area-inset-bottom',bottom+'px');
    for(const edge of ['left','right'])style.setProperty('--tg-content-safe-area-inset-'+edge,side+'px');
    window.dispatchEvent(new Event('resize'));
    window.visualViewport.dispatchEvent(new Event('resize'));
    await document.fonts.ready;
    // Allow ResizeObserver, the WebGL canvas and the Unity menu camera to catch up.
    for(let i=0;i<5;i++)await new Promise(requestAnimationFrame);
  },{top,bottom,side});
}

function measure(){
  const issues=[];
  const bounds=selector=>document.querySelector(selector).getBoundingClientRect();
  const safe=bounds('#safe');
  const controls=document.querySelectorAll('#mast button,#menu button');
  const id=el=>el.id||el.dataset.hero||el.dataset.panel||el.className;
  for(const selector of ['#play','#crateEntry','[data-hero="owl"]','[data-hero="bear"]',
      ...['top','settings','missions','collection','shop','bonuses','rules'].map(key=>'[data-panel="'+key+'"]')]){
    if(!Array.from(controls).some(button=>button.matches(selector)))issues.push('missing '+selector);
  }
  for(const button of controls){
    const box=button.getBoundingClientRect();
    const label=id(button);
    if(!box.width||!box.height||button.disabled){issues.push('inactive '+label);continue;}
    const overflow=Math.max(safe.left-box.left,safe.top-box.top,box.right-safe.right,box.bottom-safe.bottom);
    if(overflow>1)issues.push(label+' exceeds safe area by '+Math.ceil(overflow)+'px');
    for(const [x,y] of [[.5,.5],[.2,.5],[.8,.5],[.5,.2],[.5,.8]]){
      const target=document.elementFromPoint(box.x+x*box.width,box.y+y*box.height);
      if(!button.contains(target)){
        issues.push(label+' blocked by '+(target?id(target):'viewport'));
        break;
      }
    }
  }
  for(const element of document.querySelectorAll('#mast button,#mast strong,#mast small,#menu button,#menu span,#menu small')){
    if(!element.clientWidth||!element.clientHeight)continue;
    const dx=element.scrollWidth-element.clientWidth,dy=element.scrollHeight-element.clientHeight;
    if(dx>1||dy>1){
      const box=element.closest('button')||element;
      issues.push(id(box)+' '+element.localName+' clipped by '+dx+'×'+dy+'px ('+element.innerText.trim()+')');
    }
  }
  return {controls:controls.length,menuTop:Math.round(bounds('#menu').top),
    mastBottom:Math.round(bounds('#mast').bottom),issues};
}

async function main(){
  fs.mkdirSync(output,{recursive:true});
  const browser=await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try{
    const page=await browser.newPage({viewport:{width:384,height:832},hasTouch:true,locale:'ru-RU',serviceWorkers:'block'});
    const failures=[];
    page.on('pageerror',error=>failures.push(error.message));
    await page.route('**/*',route=>new URL(route.request().url()).origin===url.origin?route.continue():route.abort());
    await page.goto(url.href,{waitUntil:'commit'});
    await page.locator('#play').waitFor({timeout:180000});
    for(const hero of ['owl','bear']){
      const button=page.locator('[data-hero="'+hero+'"]');
      await button.tap();
      await page.locator('[data-hero="'+hero+'"][aria-pressed="true"]').waitFor();
      for(const size of screens){
        const [width,height]=size;
        await resize(page,size);
        const metrics=await page.evaluate(measure);
        const name='menu-'+hero+'-'+width+'-'+height;
        await page.screenshot({path:path.join(output,name+'.png')});
        console.log(name,JSON.stringify(metrics));
        for(const issue of metrics.issues)failures.push(name+' '+issue);
      }
    }
    // Both views share the same scrolling sheet, even when the equipment preview is open.
    await resize(page,screens[1]);
    await page.locator('[data-panel="collection"]').tap();
    const scroll=await page.locator('#panel').evaluate(el=>{el.scrollTop=el.scrollHeight;return el.scrollTop;});
    assert(scroll>0,'Expected a scrollable collection on a short screen');
    await page.locator('#closePanel').tap();
    await page.locator('[data-panel="shop"]').tap();
    await page.locator('.shelf-tabs').waitFor();
    assert.equal(await page.locator('#panel').evaluate(el=>el.scrollTop),0,'Inventory opened scrolled past the tabs');
    assert.deepEqual(failures,[]);
    console.log('HOME LAYOUT PASS · both heroes, '+screens.length+' viewports, Telegram insets, button hit areas and text bounds');
  }finally{await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
