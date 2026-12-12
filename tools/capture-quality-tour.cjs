// Capture the phone menu, 11 short playable runs and 24 repeatable viewpoints.
// Example: node tools/capture-quality-tour.cjs http://127.0.0.1:8784/unity-test/ [light]
const {chromium}=require(process.env.DANCE_BROWSER_MODULE||'playwright');
const assert=require('node:assert/strict');
const host=new URL(process.argv[2]||'http://127.0.0.1:8784/unity-test/');
assert(['127.0.0.1','localhost'].includes(host.hostname)&&host.pathname.endsWith('/unity-test/'));
host.search='?seed=1911';
const light=process.argv[3]==='light';
const path=require('node:path'),fs=require('node:fs');
const out=path.join(__dirname,'../course-checks/quality-tour',light?'light':'standard');
fs.mkdirSync(out,{recursive:true});
(async()=>{
 const browser=await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
 const page=await browser.newPage({viewport:{width:384,height:832},hasTouch:true,deviceScaleFactor:1});
 const errors=[],rows=[];
 page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(/Exception:|Shader error|InvalidOperation|Assertion failed|MissingReference/.test(m.text())) errors.push(m.text().slice(0,200));});
 await page.route('**/*',r=>new URL(r.request().url()).origin===host.origin?r.continue():r.abort());
 await page.addInitScript(()=>{
  let cb;Object.defineProperty(window,'onMountainState',{get:()=>cb,set:v=>{cb=s=>{window.ride=s;v(s);};}});
  // Number of submissions and approximate submitted triangles. Do not infer frame rate from software GL.
  window.stats=[];let calls=0,tris=0;
  for(const name of ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced']){
   const fn=WebGL2RenderingContext.prototype[name];
   WebGL2RenderingContext.prototype[name]=function(...p){calls++;tris+=(p[name.includes('Elements')?1:2]/3)*(name.includes('Instanced')?p.at(-1):1);return fn.apply(this,p);};
  }
  function frame(t){if(calls){stats.push([calls,Math.round(tris)]);if(stats.length>15)stats.shift();calls=tris=0;}requestAnimationFrame(frame);}requestAnimationFrame(frame);
 });
 await page.goto(host.href,{waitUntil:'commit'});
 const tap=s=>page.locator(s).tap(), wait=(s,v)=>page.waitForFunction(s,v,{timeout:65000});
 const shot=async n=>{await page.waitForTimeout(300);const row=await page.evaluate(()=>[ride.courseMode,ride.stage,Math.round(ride.metres),ride.phase,stats.at(-1)]);rows.push([n,...row]);await page.screenshot({path:path.join(out,n+'.png')});console.log(n,JSON.stringify(row));fs.writeFileSync(path.join(out,'tour.json'),JSON.stringify({rows,errors},null,2));};
 await page.locator('#play').waitFor({timeout:150000});await tap('[data-hero="bear"]');await wait(()=>ride.hero==='bear');await shot('00-menu-bear');await tap('[data-hero="owl"]');await wait(()=>ride.hero==='owl');await shot('00-menu-owl');
 if(light){await tap('[data-panel="settings"]');await page.locator('.graphics-mode select').selectOption('light');await tap('#closePanel');}
 await tap('[data-panel="settings"]');await page.getByRole('button',{name:'Осмотр трассы',exact:true}).tap();await wait(()=>ride.phase==='review');
 const set=async n=>{await page.locator('#seek').evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));},n);await wait(m=>Math.abs(ride.metres-m)<2,n);};
 const route=[['01',20],['02',4017],['03',8188],['04',12130],['05',16104],['06',20007],['07',24082],['08',28118],['09',32115],['10',46,'tubing'],['11',52,'sled']];
 for(const [name,n,mode='normal'] of route){
  if(mode!=='normal'){await page.locator('#reviewRide').selectOption(mode);await wait(m=>ride.courseMode===m,mode);}
  await set(n);await tap('#reviewPlay');await wait(m=>ride.phase==='play'&&ride.metres>m+1,n);await shot(name+'-live');
  assert.equal(rows.at(-1)[1],mode);assert.equal(rows.at(-1)[4],'play');
  if(mode==='normal')assert.equal(rows.at(-1)[2],Number(name)-1);
  await wait(m=>ride.metres>m+18||ride.phase!=='play',n);
  // A collision can finish the run while a remote browser is taking the screenshot.
  await page.evaluate(()=>{if(ride.phase==='play')document.getElementById('pause').click();});
  await wait(()=>['pause','over','finish'].includes(ride.phase));
  if(await page.evaluate(()=>ride.phase==='pause'))await tap('#exitPaused');
  else await tap('#exitResult');
  await wait(()=>ride.phase==='review');
 }
 await page.locator('#reviewRide').selectOption('normal');await wait(()=>ride.courseMode==='normal');
 for (const n of [0,78,443,3970,4291,5857,8010,9523,11973,12155,13785,15972,17422,19974,22229,23974,24232,26237,27975,28698,31972,32165,33825,35973]){
   await set(n);await tap('#reviewFold');await shot('at-'+n);await tap('#reviewFold');
 }
 assert.equal(rows.length,37);
 if(errors.length)throw Error(JSON.stringify(errors));console.log('TOUR PASS');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
