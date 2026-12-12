const assert=require('node:assert/strict');
require('../unity/OwlSlope/Assets/WebGLTemplates/MountainRace/save.js');
const {create,leaderboard}=globalThis.MountainSaves;
const storage=new Map();
const driver={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)};
const write=(k,v)=>driver.setItem(k,JSON.stringify(v));
function telegram(id,values){
  const writes=[],reads=[];
  return {initData:'fixture',initDataUnsafe:{user:{id}},isVersionAtLeast:v=>v==='6.9',writes,reads,CloudStorage:{
    getItems:(keys,cb)=>{reads.push(keys);queueMicrotask(()=>cb(null,Object.fromEntries(keys.map(k=>[k,values[k]]))));},
    setItem:(k,v,cb)=>{writes.push(k);values[k]=v;queueMicrotask(()=>cb(null,true));}
  }};
}
async function checkRaceMissions(){
  const profile=create({channel:'test'});await profile.load();
  profile.change(['missions'],d=>{d.missions=[
    {id:'dist',n:400,reward:40},{id:'combo',n:6,reward:40},{id:'tricks',n:14,reward:40}
  ];});
  const race={mode:'crate',phase:'over',crateLap:2,metres:36012,scoreDistance:12,
    gates:2,maxGateStreak:2,tricks:5,maxCombo:7,lettersTotal:1};
  profile.unlock(race);
  assert.equal(profile.data.coll[0].dist,36012,'letters retain their absolute course coordinates');
  assert(profile.finish('lap2-short',race));
  assert.equal(profile.data.mdone,0,'starting a second lap and doing tricks cannot complete distance or gate streaks');
  assert(profile.finish('lap2-streak',{...race,metres:36399,scoreDistance:399,gates:6,maxGateStreak:6}));
  assert.equal(profile.data.mdone,1);
  assert(profile.data.missions.some(m=>m.id==='dist'));
  assert(profile.finish('lap2-distance',{...race,metres:36400,scoreDistance:400,gates:0,tricks:0,maxGateStreak:0,maxCombo:0}));
  assert.equal(profile.data.mdone,2);
  assert.equal(MountainSaves.rideDistance({mode:'normal',metres:36012.5}),36012);
  assert.equal(MountainSaves.rideDistance({mode:'sled',metres:52.4}),52);
}
async function main(){
  await checkRaceMissions();
  const oldData={season:'2026-11-30',hero:'bear',coins:9200,best:47000,seasonScore:64000,seasonGift:8000,seasonCollected:8600,
    mag:3,boost:4,helmets:3,ownedGear:['fireboard','orangeHelmet'],headgear:{bear:'orangeHelmet'},gear:{owl:'fireboard'},
    tuning:{fireboard:2},payments:{fireboard:'feathers',orangeHelmet:'feathers'},coll:[{w:0,i:0}],fis:[1,9],fisContexts:[1001,9001],
    mdone:7,fisIntroSeen:true,meet:{feathers:53,goldenOwl:true,prizeFeather:true,bestStage:8},confirmedUses:2,verifiedFeathers:22,legacyFeathers:31};
  const old={schema:1,uid:127,updated:Date.now()+100000,data:oldData,rows:[{score:47000}],recent:['old.result']};
  write('bsova_tg127_coins',9200);write('bsova_coins',9200);
  write('bsova_tg127_unity_release_v1',old);write('bsova_unity_release_v1',{...old,uid:0});
  write('bsova_tg127_unity_release_v1_scores_2026-11-30',[{runId:'old.receipt'}]);
  write('bsova_tg127_unity_release_v1_pass',{mode:'tubing',runId:'old.ticket'});
  const values={save:JSON.stringify({...oldData,uid:127}),unity_release_v1:JSON.stringify(old)};
  const archived=new Map(storage),app=telegram(127,values);
  const p=create({storage:driver,app,channel:'production'});await p.load();
  function empty(profile){
    assert.equal(profile.data.hero,'owl');assert.equal(profile.availableFeathers(),0);
    for(const k of ['coins','best','seasonScore','seasonCollected','seasonGift','helmets','mag','boost','mdone','confirmedUses','verifiedFeathers'])assert.equal(profile.data[k],0,k);
    for(const k of ['fis','fisContexts','coll','ownedGear'])assert.deepEqual(profile.data[k],[],k);
    assert.deepEqual(profile.data.gear,{owl:'standard',bear:'standard'});
    assert.equal(profile.data.fisIntroSeen,false);assert.equal(profile.data.meet.feathers,0);
    assert(!profile.data.meet.prizeFeather);assert.equal(profile.pendingPass,null);assert.equal(profile.pendingScores.length,0);assert.equal(profile.rows.length,0);
  }
  empty(p);empty(create({storage:driver,channel:'production'}));assert.deepEqual(app.reads,[['unity_release_v2']]);
  const run={mode:'normal',phase:'over',rankedResult:true,stage:0,seed:1911,hero:'bear',score:1400,metres:1343,elapsed:72,coins:19,trainingFruit:19,gifts:2,aidKits:1};
  p.change(['hero'],d=>d.hero='bear');assert(p.finish('run-1',run));
  assert.equal(p.finish('run-1',run),false);assert.equal(p.finish('run-2',{...run,mode:'review'}),false);
  p.unlock({fis:[9],lettersTotal:2});
  await new Promise(r=>setTimeout(r,2));
  assert(app.writes.length&&app.writes.every(k=>k==='unity_release_v2'));
  for(const [k,v] of archived)assert.equal(storage.get(k),v);
  const secondDevice=create({app,channel:'production'});await secondDevice.load();
  assert.equal(secondDevice.data.coins,19);assert.equal(secondDevice.data.best,1400);assert.equal(secondDevice.data.hero,'bear');
  // An old, still-open client writes its own copy after the release.
  values.unity_release_v1=JSON.stringify({...old,updated:Date.now()+500000,data:{...oldData,coins:15000}});
  const after=create({storage:driver,app,channel:'production'});await after.load();
  assert.equal(after.data.coins,19);assert.equal(after.data.best,1400);assert.equal(after.data.seasonScore,1400);
  assert.deepEqual(after.data.fis,[9]);assert.equal(after.data.coll.length,2);assert.equal(after.data.meet.gifts,2);
  const lower=create({storage:driver,app:telegram(998,values),channel:'production'});await lower.load();empty(lower);
  const lateApp=telegram(620,{});let delayedRead;lateApp.CloudStorage.getItems=(keys,cb)=>{assert.deepEqual(keys,['unity_release_v2']);delayedRead=cb;};
  const late=create({storage:driver,app:lateApp,channel:'production',cloudWait:1});await late.load();
  late.finish('while-waiting',{...run,coins:3});late.unlock({fis:[8]});
  delayedRead(null,{unity_release_v1:JSON.stringify({...old,uid:620}),save:JSON.stringify({...oldData,uid:620})});
  assert.equal(late.data.coins,3);assert.equal(late.data.best,1400);assert.deepEqual(late.data.fis,[8]);
  const calls=[];
  global.fetch=async(url,options)=>{calls.push([url,JSON.parse(options.body)]);return {ok:true,json:async()=>({ok:true,ticket:'test-ticket',rows:[],rank:1,weekRank:1})};};
  const test=leaderboard({channel:'test',leaderboardEndpoint:'https://example.invalid/should-never-be-called'},app,p);
  assert.equal(await test.submit(run),null);assert.equal((await test.top('all')).rows[0].score,1400);assert.equal(calls.length,0);
  const prod=leaderboard({channel:'production',leaderboardEndpoint:'https://example.invalid/acceptance-fixture'},app,lower);
  await prod.submit(run,'device.run0001',prod.begin('normal','bear',1911,'device.run0001'));await prod.top('week');
  assert.equal(calls[0][1].action,'begin');
  assert.deepEqual(calls[1][1],{action:'submit',initData:'fixture',scoring:3,season:MountainSaves.season,mode:'normal',seed:1911,ticket:'test-ticket',walletOnly:false,feathers:0,runId:'device.run0001',score:1400,dist:1343,dur:72,hero:'bear',stage:1,coins:19,trainingFruit:19,courseFruit:0,crevasseCoins:0,gates:0,rings:0,rules:0});
  assert.deepEqual(calls[2][1],{action:'leaderboard',initData:'fixture',period:'week'});
  for(const update of [{phase:'play'},{phase:'pause'},{rankedResult:false},{mode:'review'},{mode:'free'},{mode:'sprint'}])
    assert.equal(await prod.submit({...run,...update},'device.ignored'),null);
  assert.equal(calls.length,3);
  const candidate=create({storage:driver,app,channel:'progression'});await candidate.load();
  assert.equal(candidate.data.best,0);assert.equal(candidate.data.coins,0);
  const giftProfile=create({storage:driver,app:telegram(543,{}),channel:'production'});await giftProfile.load();
  assert.equal(giftProfile.data.confirmedGift,null);
  giftProfile.confirmSeasonTotals({giftFruit:37,verifiedFeathers:3});
  giftProfile.finish('offline-score',{...run,metres:5001,coins:60,courseFruit:40,trainingFruit:20});
  assert.equal(giftProfile.data.seasonGift,0);assert.equal(giftProfile.data.confirmedGift,37);
  assert(giftProfile.buy('helmets'));assert.equal(giftProfile.data.coins,10);assert.equal(giftProfile.data.confirmedGift,37);
  giftProfile.confirmSeasonTotals({giftFruit:10030,giftIssued:true});giftProfile.confirmSeasonTotals({giftFruit:37,giftIssued:false});
  assert.equal(giftProfile.data.confirmedGift,10030);assert(giftProfile.data.giftIssued);
  candidate.unlock({fis:[9],fisContexts:[9001,9001,9072]});assert.deepEqual(candidate.data.fisContexts,[9001,9072]);
  candidate.finish('device.quit0001',{...run,rankedResult:false});assert.equal(candidate.data.best,0);assert.equal(candidate.rows.length,0);
  candidate.finish('device.new0002',run);assert.equal(candidate.data.best,1400);assert.equal(candidate.rows.length,1);
  assert(!candidate.finish('device.quit0001',run));assert.equal(candidate.data.coins,38);
  const previewConfig={channel:'progression',previewBoard:'https://example.invalid/isolated'};
  const board=leaderboard(previewConfig,app,candidate);
  const ticket=await board.begin('normal','bear',1911,'device.rank0002');
  const online=global.fetch;global.fetch=async()=>{throw Error('offline');};
  await assert.rejects(board.submit(run,'device.rank0002',ticket));assert.equal(candidate.pendingScores.length,1);
  global.fetch=online;
  const reopened=create({storage:driver,app,channel:'progression'});await reopened.load();
  await leaderboard(previewConfig,app,reopened).flush();assert.equal(reopened.pendingScores.length,0);
  const [endpoint,payload]=calls.at(-1);assert.equal(endpoint,previewConfig.previewBoard);
  assert.equal(payload.runId,'device.rank0002');assert.match(payload.tester,/^[a-f0-9]{32}$/);assert(!('initData' in payload));
  console.log('PASS full launch reset, same-account cloud restore, stale v1 tab, once-only wallet and queued score');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
