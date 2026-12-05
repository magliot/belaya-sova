// Exercise the actual browser journal across reloads, a lost reply and two independent devices.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const box=vm.createContext({console,crypto:require('node:crypto').webcrypto,TextEncoder,setTimeout:()=>0,clearTimeout(){}});
const template=path.resolve(__dirname,'../unity/OwlSlope/Assets/WebGLTemplates/MountainRace');
for(const f of ['save','crate-data','crate-map','crate-race'])vm.runInContext(fs.readFileSync(path.join(template,f+'.js'),'utf8'),box);
const map=box.CrateMap,server={unlocked:1,fruit:0,feathers:0,giftFruit:340,marks:[]};let lost=false;
const app={initData:'test-profile-only',initDataUnsafe:{user:{id:123}},isVersionAtLeast:()=>false};
function device(values=new Map()){
  const storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)};
  const profile=box.MountainSaves.create({storage,channel:'production',app});
  const call=async(action,b)=>{
    if(action==='crateSync'){
      for(const [slot,d] of b.moves){
        if(slot===-1){if(d===36000)server.unlocked=Math.max(server.unlocked,b.lap+1);continue;}
        const reward=map.collect(server.marks,b.lap,slot);server.fruit+=reward.fruit;server.giftFruit+=reward.fruit;server.feathers+=reward.feathers;
      }
      if(lost){lost=false;throw Error('response lost after durable write');}
    }
    return {...structuredClone(server),ticket:'fixture'};
  };
  return {store:values,profile,client:box.MountainCrateRace.create({storage,profile,remote:true,call})};
}
(async()=>{
  let a=device();await a.profile.load();
  let run=await a.client.begin(1,'owl','first.run');
  a.client.pickup(run,0,map.location(1,0));lost=true;await assert.rejects(a.client.flush());
  assert.equal(server.giftFruit,341);assert.equal(a.client.view().giftFruit,341);
  a=device(a.store);await a.client.refresh();
  assert.equal(a.client.view().giftFruit,341);assert.equal(a.profile.data.coins,1);
  run=await a.client.begin(1,'bear','next.run');
  for(let i=1;i<=55;i++)a.client.pickup(run,i,map.location(1,i));
  await a.client.flush();
  assert(a.profile.buy('helmets'));assert.equal(a.profile.data.coins,6);
  assert.equal(a.client.view().giftFruit,396);
  const b=device(a.store);await b.client.refresh();await b.client.refresh();
  assert.equal(b.profile.data.coins,6);assert.equal(b.profile.data.confirmedGift,396);
  const fresh=device();await fresh.client.refresh();
  assert.equal(fresh.client.view().giftFruit,396);
  assert.equal(map.remaining(fresh.client.view().marks,1).fruit,3648-56);
  a.client.progress(run,35999);await a.client.flush();assert.equal(server.unlocked,1);
  a.client.progress(run,36000,true);await a.client.flush();assert.equal(server.unlocked,2);
  assert.equal(map.remaining(server.marks,2).carry,3648-56);
  console.log('CRATE CLIENT PASS: 340 → 341 after lost reply / restart, two devices share fruit IDs, wallet 56 → 6, crate 396, finish opens lap 2');
})().catch(e=>{console.error(e);process.exitCode=1;});
