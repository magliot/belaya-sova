/* Durable contact journal. Only the signed server can change the official race or select its winner. */
var MountainCrateRace=(function(){
  function create({storage,profile,remote,call,onUpdate=()=>{}}){
    const season='2026-11-30-release',key=profile.key+'_crate_1911_v1';
    const initial={unlocked:1,fruit:0,feathers:0,giftFruit:profile.data.confirmedGift??profile.data.seasonGift,marks:[]};
    let data;
    try{data=JSON.parse(storage?.getItem(key)||'null');}catch{}
    if(!data||!Array.isArray(data.queue)||!Array.isArray(data.confirmed?.marks))data={confirmed:initial,queue:[]};
    let work=null,timer=null,delay=9000;
    function save(){storage?.setItem(key,JSON.stringify(data));}
    function accept(r){
      if(!Number.isSafeInteger(r.unlocked)||!Array.isArray(r.marks))throw Error('Сервер гонки временно недоступен');
      if(r.fruit<data.confirmed.fruit||r.feathers<data.confirmed.feathers||r.unlocked<data.confirmed.unlocked)return;
      data.confirmed={unlocked:r.unlocked,fruit:r.fruit,feathers:r.feathers,giftFruit:r.giftFruit,marks:r.marks};
      profile.creditCrate(r.fruit,r.feathers,remote?r:null);
    }
    function apply(model,lap,move){
      const [slot,d]=move;
      if(slot===-1){if(d===36000)model.unlocked=Math.max(model.unlocked,lap+1);return;}
      const reward=CrateMap.collect(model.marks,lap,slot);
      model.fruit+=reward.fruit;model.giftFruit+=reward.fruit;model.feathers+=reward.feathers;
    }
    function view(){
      const model={...data.confirmed,marks:data.confirmed.marks.slice()};
      for(const q of data.queue)for(const m of q.moves)apply(model,q.lap,m);
      return model;
    }
    function schedule(ms=delay){
      if(!remote||timer||!data.queue.length)return;
      timer=setTimeout(()=>{timer=null;flush().catch(()=>{});},ms);
    }
    function flush(){
      if(work)return work;
      work=(async()=>{
        while(data.queue.length){
          const q=data.queue[0],moves=q.moves.slice(0,96);
          if(remote){
            const r=await call('crateSync',{season,lap:q.lap,hero:q.hero,runId:q.runId,ticket:q.ticket,moves});
            accept(r);
          }else{
            for(const m of moves)apply(data.confirmed,q.lap,m);
            profile.creditCrate(data.confirmed.fruit,data.confirmed.feathers,null);
          }
          q.moves.splice(0,moves.length);if(!q.moves.length)data.queue.shift();
          save();delay=9000;onUpdate();
        }
      })().catch(e=>{delay=Math.min(60000,delay*2);throw e;}).finally(()=>{work=null;if(remote)schedule();else if(data.queue.length)queueMicrotask(()=>flush().catch(()=>{}));});
      return work;
    }
    async function refresh(){
      await flush();
      if(remote){const r=await call('crateState',{season});accept(r);save();}
      return view();
    }
    async function begin(lap,hero,runId){
      await flush();
      let ticket='';
      if(remote){
        const r=await call('crateStart',{season,lap,hero,runId});
        accept(r);ticket=r.ticket;save();
      }
      const m=view();
      if(lap>m.unlocked)throw Error('Этот круг ещё не открыт');
      return {lap,hero,runId,ticket,stage:0};
    }
    function push(run,slot,d){
      let q=data.queue.at(-1);
      if(!q||q.runId!==run.runId){q={lap:run.lap,hero:run.hero,runId:run.runId,ticket:run.ticket,moves:[]};data.queue.push(q);}
      q.moves.push([slot,d]);save();
      if(remote)schedule();else flush().catch(()=>{});
    }
    function progress(run,d,finished=false){
      const stage=finished?9:Math.min(8,Math.floor(d/4000));
      while(run.stage<stage){run.stage++;push(run,-1,run.stage*4000);}
    }
    function pickup(run,slot,d){progress(run,d);push(run,slot,d);}
    return {view,refresh,begin,pickup,progress,flush,remote,get pending(){return data.queue.length>0;}};
  }
  return {create};
})();
