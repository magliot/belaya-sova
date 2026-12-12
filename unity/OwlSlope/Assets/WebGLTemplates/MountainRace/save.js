/* The launch profile has its own local and Telegram CloudStorage keys. */
(function(root) {
  'use strict';
  const defaults={best:0,coins:0,hero:'owl',muted:false,mag:0,boost:0,helmets:0,sens:4,coll:[],fis:[],
    meet:{yeti:0,feathers:0,bestStage:0},mdone:0,missions:null,vol:{music:6,sfx:8,vox:8}};
  const words=['EMCO','СОВА','ШАХТЕРСК'];
  defaults.fisContexts=[];defaults.fisIntroSeen=false;defaults.testerKey='';
  function mergeContexts(a,b){
    const result=[];
    for(const n of [...a,...b]){
      const rule=Math.floor(n/1000);
      if(Number.isInteger(n)&&rule>=1&&rule<=10&&n%1000>0&&!result.includes(n)&&result.filter(v=>Math.floor(v/1000)===rule).length<2)result.push(n);
    }
    return result;
  }
  const ranked=s=>s.mode==='normal'&&s.phase==='over'&&s.rankedResult===true;
  const season='2026-11-30-release',profileVersion=2,giftGoal=10000;
  const giftCredit=s=>s.mode==='crate'?count(s.crateFruit):0;
  const rideDistance=s=>count(s.mode==='crate'?s.scoreDistance:s.metres);
  const missions=[
    ['gates','Ворота','gates',[12,25,40,60]],['combo','Ворота подряд','maxGateStreak',[6,12,20,30]],
    ['coins','Мандарины','coins',[25,50,90,140]],['dist','Метры','metres',[400,900,1600,2500]],
    ['tricks','Трюки','tricks',[2,5,9,14]],['polite','Вежливые обгоны','polite',[2,5,8,12]],
    ['score','Очки','score',[1500,4000,8000,15000]],['stage','Этап','stage',[2,3,4,6]],
    ['feather','Золотые перья','feathers',[1,1,2,2]]];
  const upgrades=[280,385,510,660,850];
  const helmetPrice=50,featherPrice=10;
  const items={fireboard:['owl','gear'],carveSkis:['bear','gear'],orangeHelmet:['bear','headgear'],pinkGoggles:['owl','headgear']};
  const isBonus=mode=>mode==='tubing'||mode==='sled';
  defaults.gear={owl:'standard',bear:'standard'};
  defaults.headgear={owl:'standard',bear:'standard'};
  defaults.ownedGear=[];defaults.tuning={fireboard:0,carveSkis:0,orangeHelmet:0,pinkGoggles:0};
  defaults.payments={};defaults.ticketUses={};defaults.confirmedUses=0;defaults.season=season;
  defaults.seasonScore=0;defaults.seasonCollected=0;defaults.seasonGift=0;defaults.verifiedFeathers=0;
  defaults.cratePaid=0;defaults.cratePlumes=0;defaults.confirmedGift=null;defaults.giftIssued=false;
  const clone=v=>JSON.parse(JSON.stringify(v));
  const count=v=>Number.isFinite(v)?Math.max(0,Math.floor(v)):0;
  function weekStart(ms){
    const shift=3*3600000,d=new Date(ms+shift);
    return Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()-(d.getUTCDay()+6)%7)-shift;
  }
  const obj=v=>v&&typeof v==='object'&&!Array.isArray(v);
  function parse(raw){try{return JSON.parse(raw);}catch{return null;}}
  function clean(raw={}){
    const d=clone(defaults);
    if(!obj(raw))return d;
    for(const k of ['coins','mag','boost','helmets','mdone'])d[k]=count(raw[k]);
    if(raw.season===season)for(const k of ['best','seasonScore','seasonCollected','seasonGift','verifiedFeathers'])d[k]=count(raw[k]);
    if(raw.season===season){
      d.cratePaid=count(raw.cratePaid);d.cratePlumes=count(raw.cratePlumes);
      if(Number.isSafeInteger(raw.confirmedGift)&&raw.confirmedGift>=0)d.confirmedGift=raw.confirmedGift;
      d.giftIssued=raw.giftIssued===true;
    }
    d.hero=raw.hero==='bear'?'bear':'owl';d.muted=raw.muted===true;
    d.sens=Number.isFinite(raw.sens)?Math.min(10,Math.max(1,Math.round(raw.sens))):4;
    d.mag=Math.min(5,d.mag);d.boost=Math.min(5,d.boost);
    for(const [key,[hero,slot]] of Object.entries(items)){
      if(Array.isArray(raw.ownedGear)&&raw.ownedGear.includes(key))d.ownedGear.push(key);
      if(d.ownedGear.includes(key)){
        if(raw[slot]?.[hero]===key||raw[slot]?.[hero]==null)d[slot][hero]=key;
        d.tuning[key]=Math.min(2,count(raw.tuning?.[key]));
      }
    }
    if(obj(raw.vol))for(const k of Object.keys(d.vol))if(Number.isFinite(raw.vol[k]))d.vol[k]=Math.min(10,count(raw.vol[k]));
    if(obj(raw.meet))d.meet={...d.meet,...raw.meet};
    d.meet.feathers=count(d.meet.feathers);
    d.confirmedUses=count(raw.confirmedUses);
    for(const id of d.ownedGear)if(raw.payments?.[id]==='feathers')d.payments[id]='feathers';
    for(const [device,uses] of Object.entries(raw.ticketUses||{}))
      if(/^[a-f0-9]{16}$/.test(device)&&Number.isSafeInteger(uses)&&uses>0)d.ticketUses[device]=uses;
    if(Array.isArray(raw.fis))d.fis=[...new Set(raw.fis.filter(n=>Number.isInteger(n)&&n>=1&&n<=10))];
    if(Array.isArray(raw.fisContexts))d.fisContexts=mergeContexts([],raw.fisContexts);
    d.fisIntroSeen=raw.fisIntroSeen===true;
    if(/^[a-f0-9]{32}$/.test(raw.testerKey||''))d.testerKey=raw.testerKey;
    if(Array.isArray(raw.coll))d.coll=raw.coll.filter(v=>obj(v)&&Number.isInteger(v.w)&&words[v.w]&&Number.isInteger(v.i)&&words[v.w][v.i]);
    if(Array.isArray(raw.missions))d.missions=raw.missions.filter(m=>obj(m)&&missions.some(([id])=>id===m.id)&&m.n>0&&Number.isFinite(m.reward)).slice(0,3);
    return d;
  }
  function completeMissions(d){
    d.missions=d.missions||[];
    while(d.missions.length<3){
      const available=missions.filter(([id])=>!d.missions.some(m=>m.id===id));
      const chosen=available[Math.floor(Math.random()*available.length)],level=Math.min(3,Math.floor(d.mdone/4));
      d.missions.push({id:chosen[0],n:chosen[3][level],reward:40+30*level+10*Math.floor(Math.random()*3)});
    }
  }
  function owner(app){const id=app?.initDataUnsafe?.user?.id;return app?.initData&&Number.isSafeInteger(id)&&id>0?id:0;}
  function create({storage,app,channel='test',now=Date.now,onChange=()=>{},cloudWait=3000}){
    const uid=owner(app),scope=uid?'tg'+uid+'_':'';
    const cloudKey='unity_'+(channel==='progression'?'progression':channel==='production'?'release':'test')+'_v'+profileVersion;
    const key='bsova_'+scope+cloudKey, cloud=uid&&app?.isVersionAtLeast?.('6.9')?app.CloudStorage:null;
    const get=k=>{try{return parse(storage?.getItem(k));}catch{return null;}};
    const put=(k,v)=>{try{storage?.setItem(k,JSON.stringify(v));}catch{}};
    const valid=v=>obj(v)&&v.schema===profileVersion&&v.uid===uid&&obj(v.data);
    const cached=get(key),queueKey=key+'_scores_'+season,storedScores=get(queueKey);
    let pendingScores=Array.isArray(storedScores)?storedScores:[];
    let record=valid(cached)?{...cached,data:clean(cached.data)}:
      {schema:profileVersion,uid,updated:0,lastRun:'',rows:[],data:clean()};
    const initial=clone(record.data);
    if(cached?.data?.season!==season||!Array.isArray(record.rows))record.rows=[];
    let device=get(key+'_ticket_device'),pendingPass=get(key+'_pass');
    function ticketDevice(){
      if(!/^[a-f0-9]{16}$/.test(device||'')){
        device=Array.from(crypto.getRandomValues(new Uint8Array(8)),n=>n.toString(16).padStart(2,'0')).join('');
        put(key+'_ticket_device',device);
      }
      return device;
    }
    let writing=false,queued=false,readyForWrite=!cloud,changed=false,loaded,lastCloudError='';
    const edited=new Set(),gearChoices={gear:new Set(),headgear:new Set()};
    function sendCloud(){
      if(!cloud||writing||!readyForWrite||!queued)return;
      const envelope={...record,rows:undefined,recent:undefined};
      const encoded=JSON.stringify(envelope);
      if(new TextEncoder().encode(encoded).length>4096){lastCloudError='Большой профиль сохранён на устройстве.';return;}
      writing=true;queued=false;
      try{cloud.setItem(cloudKey,encoded,err=>{
        writing=false;lastCloudError=err?'Облачное сохранение недоступно.':'';
        if(queued)sendCloud();
      });}catch{writing=false;lastCloudError='Облачное сохранение недоступно.';}
    }
    function notify(){onChange(record.data);}
    function availableFeathers(){
      const d=record.data;
      return featherBalance(d,channel==='production'&&uid?d.verifiedFeathers:d.meet.feathers);
    }
    function commit(keys,gearHero=record.data.hero){
      changed=true;for(const k of keys)edited.add(k);
      for(const slot of Object.keys(gearChoices))if(keys.includes(slot))gearChoices[slot].add(gearHero);
      record.updated=Math.max(now(),record.updated+1);put(key,record);queued=true;sendCloud();notify();
    }
    function mergeCloud(values){
      const remote=parse(values?.[cloudKey]),localSnapshot=valid(cached)?cached:null;
      let previous=localSnapshot||null;
      if(valid(remote)&&(!previous||remote.updated>previous.updated))previous=remote;
      const merged=clean(previous?.data);
      if(localSnapshot&&valid(remote)){
        const other=clean((previous===remote?localSnapshot:remote).data);
        merged.coins+=Math.max(0,other.cratePaid-merged.cratePaid);
        merged.cratePaid=Math.max(other.cratePaid,merged.cratePaid);
        merged.cratePlumes=Math.max(other.cratePlumes,merged.cratePlumes);
        for(const [kit,[hero,slot]] of Object.entries(items)){
          if(!other.ownedGear.includes(kit))continue;
          if(!merged.ownedGear.includes(kit)){
            merged.ownedGear.push(kit);merged[slot][hero]=other[slot][hero];
            if(other.payments[kit])merged.payments[kit]=other.payments[kit];
          }
          merged.tuning[kit]=Math.max(merged.tuning[kit],other.tuning[kit]);
        }
        for(const [id,n] of Object.entries(other.ticketUses))merged.ticketUses[id]=Math.max(merged.ticketUses[id]||0,n);
        merged.confirmedUses=Math.max(merged.confirmedUses,other.confirmedUses);
        for(const k of ['best','seasonScore','seasonCollected','seasonGift','verifiedFeathers'])merged[k]=Math.max(merged[k],other[k]);
        if(other.confirmedGift!==null)merged.confirmedGift=Math.max(merged.confirmedGift||0,other.confirmedGift);
        merged.giftIssued=merged.giftIssued||other.giftIssued;
        merged.meet.feathers=Math.max(merged.meet.feathers,other.meet.feathers);
      }
      const cloudCratePaid=merged.cratePaid;
      if(changed){
        record.updated=Math.max(record.updated,(previous?.updated||0)+1);
        // A slow Telegram callback must preserve edits already made during this session.
        const known=new Set(merged.ownedGear);
        for(const k of edited)if(k in defaults){
          if(k==='best')merged.best=Math.max(record.data.best,merged.best);
          else if(k==='cratePaid'||k==='cratePlumes'||k==='confirmedUses'||k==='verifiedFeathers'||k==='confirmedGift')merged[k]=Math.max(record.data[k],merged[k]);
          else if(k==='giftIssued')merged[k]=merged[k]||record.data[k];
          else if(k==='meet'){
            for(const name of ['prizeFeather','goldenOwl'])if(record.data.meet[name])merged.meet[name]=true;
            merged.meet.bestStage=Math.max(count(merged.meet.bestStage),count(record.data.meet.bestStage));
            for(const name of ['gifts','aidKits','feathers','yeti'])merged.meet[name]=Math.max(0,count(merged.meet[name])+count(record.data.meet[name])-count(initial.meet[name]));
          }else if(k==='ownedGear')merged.ownedGear=[...new Set([...merged.ownedGear,...record.data.ownedGear])];
          else if(k==='ticketUses'){for(const [id,n] of Object.entries(record.data.ticketUses))merged.ticketUses[id]=Math.max(merged.ticketUses[id]||0,n);}
          else if(k==='payments'){for(const [id,via] of Object.entries(record.data.payments))if(!known.has(id))merged.payments[id]=via;}
          else if(k in gearChoices){for(const hero of gearChoices[k])merged[k][hero]=record.data[k][hero];}
          else if(k==='tuning'){for(const kit of Object.keys(initial.tuning))merged.tuning[kit]=Math.max(merged.tuning[kit],record.data.tuning[kit]);}
          else if(k==='fis')merged.fis=[...new Set([...merged.fis,...record.data.fis])];
          else if(k==='fisContexts')merged.fisContexts=mergeContexts(merged.fisContexts,record.data.fisContexts);
          else if(k==='testerKey')merged.testerKey=merged.testerKey||record.data.testerKey;
          else if(k==='coll'){
            for(const c of record.data.coll)if(!merged.coll.some(entry=>entry.w===c.w&&entry.i===c.i))merged.coll.push(c);
          }else if(['coins','helmets','mdone','boost','mag','seasonScore','seasonCollected','seasonGift'].includes(k)){
            const overlap=k==='coins'?Math.min(Math.max(0,record.data.cratePaid-initial.cratePaid),Math.max(0,cloudCratePaid-initial.cratePaid)):0;
            merged[k]=Math.max(0,merged[k]+record.data[k]-initial[k]-overlap);
            if(k==='boost'||k==='mag')merged[k]=Math.min(5,merged[k]);
          }
          else merged[k]=record.data[k];
        }
      }else if(previous){record.updated=previous.updated||0;record.lastRun=previous.lastRun||'';}
      record.data=merged;completeMissions(merged);readyForWrite=true;
      if(previous||changed)put(key,record);
      if(queued)sendCloud();notify();
    }
    return {
      get data(){return record.data;},get rows(){return record.rows;},get cloudError(){return lastCloudError;},key,uid,
      load(){
        if(loaded)return loaded;
        completeMissions(record.data);
        if(!cloud){loaded=Promise.resolve(record.data);return loaded;}
        loaded=new Promise(resolve=>{
          // Keep local play responsive when Telegram is slow to return this profile.
          const timer=setTimeout(()=>{lastCloudError='Облако пока недоступно. Используется профиль устройства.';resolve(record.data);},cloudWait);
          try{cloud.getItems([cloudKey],(err,values)=>{
            clearTimeout(timer);
            if(!err){lastCloudError='';mergeCloud(values);}
            else lastCloudError='Облако пока недоступно. Используется профиль устройства.';
            resolve(record.data);
          });}catch{clearTimeout(timer);lastCloudError='Облако пока недоступно.';resolve(record.data);}
        });return loaded;
      },
      change(keys,edit,hero){edit(record.data);commit(keys,hero);},
      get pendingScores(){return pendingScores;},
      savePending(scores){pendingScores=scores;put(queueKey,scores);},
      availableFeathers,
      creditCrate(fruit,feathers,official){
        const d=record.data,coins=Math.max(0,fruit-d.cratePaid),plumes=Math.max(0,feathers-d.cratePlumes);
        if(coins||plumes){
          d.coins+=coins;d.cratePaid+=coins;d.cratePlumes+=plumes;d.meet.feathers+=plumes;
          if(!official)d.seasonGift+=coins;
          commit(['coins','cratePaid','cratePlumes','meet','seasonGift']);
        }
        if(official)this.confirmSeasonTotals(official);
      },
      confirmSeasonTotals(totals){
        const d=record.data,keys=[];
        if(Number.isSafeInteger(totals.verifiedFeathers)&&totals.verifiedFeathers>d.verifiedFeathers){
          d.verifiedFeathers=totals.verifiedFeathers;keys.push('verifiedFeathers');
        }
        if(Number.isSafeInteger(totals.giftFruit)&&totals.giftFruit>=0&&(d.confirmedGift===null||totals.giftFruit>d.confirmedGift)){
          d.confirmedGift=totals.giftFruit;keys.push('confirmedGift');
        }
        if(totals.giftIssued===true&&!d.giftIssued){d.giftIssued=true;keys.push('giftIssued');}
        if(keys.length)commit(keys);
      },
      get pendingPass(){return pendingPass;},
      savePass(pass){pendingPass=pass;put(key+'_pass',pass);},
      confirmUses(n){
        if(Number.isSafeInteger(n)&&n>record.data.confirmedUses){record.data.confirmedUses=n;commit(['confirmedUses']);}
      },
      useBonus(mode,id){
        if(!isBonus(mode)||!id)return false;
        if(record.lastTicket===id)return true;
        const d=record.data;
        if(featherBalance(d)<featherPrice)return false;
        const deviceId=ticketDevice();
        d.ticketUses[deviceId]=(d.ticketUses[deviceId]||0)+1;
        record.lastTicket=id;commit(['ticketUses']);return true;
      },
      testerKey(){
        if(!record.data.testerKey){
          record.data.testerKey=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
          commit(['testerKey']);
        }
        return record.data.testerKey;
      },
      buy(kind,currency,upgradeItem){
        const s=record.data,cost=price(s,kind,currency,upgradeItem);
        const feathers=kind in items;
        if(cost==null||(feathers?availableFeathers():s.coins)<cost)return false;
        if(!feathers)s.coins-=cost;
        if(feathers){
          s.payments[kind]='feathers';
          const [hero,slot]=items[kind];s.ownedGear.push(kind);s[slot][hero]=kind;
          commit(['payments','ownedGear',slot],hero);
        }else if(kind==='tune'){
          s.tuning[upgradeItem||s.gear[s.hero]]++;commit(['coins','tuning']);
        }else{s[kind]++;commit(['coins',kind]);}
        return true;
      },
      unlock(state){
        const d=record.data,keys=[];
        if(state.feather&&!d.meet.prizeFeather){d.meet.prizeFeather=true;keys.push('meet');}
        if(Array.isArray(state.fis)){
          const added=state.fis.filter(n=>Number.isInteger(n)&&n>=1&&n<=10&&!d.fis.includes(n));
          if(added.length){d.fis.push(...added);keys.push('fis');}
        }
        if(Array.isArray(state.fisContexts)){
          const next=mergeContexts(d.fisContexts,state.fisContexts);
          if(next.length!==d.fisContexts.length){d.fisContexts=next;keys.push('fisContexts');}
        }
        let needed=count(state.lettersTotal);
        while(needed>d.coll.length){
          let w=0;while(w<words.length&&d.coll.filter(c=>c.w===w).length>=words[w].length)w++;
          if(w===words.length)break;
          const i=d.coll.filter(c=>c.w===w).length;d.coll.push({w,i,ch:words[w][i],date:new Date(now()).toLocaleDateString('ru-RU'),dist:count(state.metres)});
          keys.push('coll');
        }
        if(keys.length)commit(keys);
      },
      finish(id,state){
        if(!id||record.lastRun===id||record.recent?.includes(id)||state.mode==='review'||!['over','finish'].includes(state.phase))return false;
        const d=record.data,stats={...state,stage:count(state.stage)+1,metres:rideDistance(state)};
        completeMissions(d);
        d.missions=d.missions.filter(m=>{
          const spec=missions.find(t=>t[0]===m.id);
          if(count(stats[spec[2]])<m.n)return true;
          d.mdone++;return false;
        });
        completeMissions(d);d.coins+=state.mode==='crate'?count(state.crevasseCoins):count(state.coins);
        if(ranked(state)){
          d.best=Math.max(d.best,count(state.score));
          d.seasonScore+=count(state.score);
          d.seasonCollected+=count(state.trainingFruit)+count(state.courseFruit);
          d.seasonGift+=giftCredit(state);
        }
        d.meet.bestStage=Math.max(count(d.meet.bestStage),stats.stage);d.meet.gifts=count(d.meet.gifts)+count(state.gifts);
        d.meet.aidKits=count(d.meet.aidKits)+count(state.aidKits);
        d.meet.feathers=count(d.meet.feathers)+(state.mode==='crate'?0:count(state.feathers));d.meet.yeti=count(d.meet.yeti)+count(state.encounters);
        record.lastRun=id;
        record.recent=[...(record.recent||[]),id].slice(-32);
        if(ranked(state))record.rows.push({score:count(state.score),dist:count(state.metres),hero:state.hero,date:now()});
        record.rows.sort((a,b)=>b.score-a.score||a.date-b.date);
        const week=record.rows.filter(r=>r.date>=weekStart(now())).slice(0,25);
        record.rows=[...new Set([...record.rows.slice(0,25),...week])].sort((a,b)=>b.score-a.score||a.date-b.date);
        commit(['missions','mdone','coins','best','meet','seasonScore','seasonCollected','seasonGift']);return true;
      }
    };
  }
  function leaderboard({channel,leaderboardEndpoint,previewBoard},app,profile){
    const preview=channel==='progression'&&!!previewBoard;
    const endpoint=preview?previewBoard:channel==='production'?leaderboardEndpoint:null;
    const canSubmit=!!endpoint&&(preview||!!app?.initData);
    let sending;
    async function call(action,payload){
      const identity=preview?{tester:profile.testerKey()}:{initData:app?.initData||''};
      const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),25000);
      try{
        const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},signal:controller.signal,
          body:JSON.stringify({action,...identity,...payload})});
        const result=await response.json();
        if(!response.ok||!result.ok){const e=Error(result.error||'Рейтинг недоступен');e.permanent=result.permanent===true;throw e;}
        return result;
      }finally{clearTimeout(timeout);}
    }
    async function sendPending(){
      const results=new Map();
      while(profile.pendingScores.length){
        const score=profile.pendingScores[0];
        try{const receipt=await call(score.walletOnly?'feathers':'submit',score);profile.confirmSeasonTotals(receipt);results.set(score.runId,receipt);}
        catch(error){if(!error.permanent)throw error;results.set(score.runId,{rejected:error.message});}
        profile.savePending(profile.pendingScores.filter(row=>row.runId!==score.runId));
      }
      return results;
    }
    function flush(){
      if(!canSubmit)return Promise.resolve(new Map());
      if(!sending)sending=sendPending().finally(()=>{sending=null;});
      return sending;
    }
    return {
      call,
      async top(period){
        if(endpoint){
          const list=await call('leaderboard',{period});
          if(canSubmit&&list.season===season){
            if(list.me)profile.confirmSeasonTotals(list.me);
            else if(period==='all')profile.confirmSeasonTotals({giftFruit:0});
          }
          return list;
        }
        if(period==='crate'&&!endpoint){const giftFruit=profile.data.seasonGift;
          const me={rank:1,score:giftFruit,giftFruit,giftGoal};return {rows:giftFruit?[{...me,name:'Мой ящик'}]:[],me,local:true};}
        if(period==='all'){
          const d=profile.data,me={rank:1,score:d.seasonScore,totalScore:d.seasonScore,collected:d.seasonCollected,giftFruit:d.seasonGift,giftGoal};
          return {rows:d.seasonScore?[{...me,name:'Мои заезды'}]:[],me:d.seasonScore?me:null,local:true};
        }
        const age=period==='week'?weekStart(Date.now()):0;
        return {rows:profile.rows.filter(r=>r.date>=age).slice(0,25).map(r=>({...r,name:'Мой заезд'})),local:true};
      },
      flush,
      async admitBonus(mode,id){
        if(channel!=='production'||!app?.initData)
          return {admitted:profile.useBonus(mode,id),reason:'Для спуска нужно 10 перьев.'};
        let pass=profile.pendingPass;
        if(pass&&pass.mode!==mode)return {admitted:false,reason:'Заверши вход в уже выбранный бонус.'};
        if(!pass){
          const d=profile.data;
          pass={season,runId:id,mode,expectedUses:d.confirmedUses,
            paidGear:Object.keys(d.payments).filter(key=>d.payments[key]==='feathers')};
          profile.savePass(pass);
        }
        await flush();
        const result=await call('bonusPass',pass);
        profile.confirmUses(result.uses);profile.savePass(null);
        return result;
      },
      async begin(mode,hero,seed,id){
        if(!canSubmit||mode!=='normal')return null;
        try{return (await call('begin',{runId:id,scoring:3,season,mode,seed,hero})).ticket||null;}
        catch{return null;}
      },
      async submit(s,id,startTicket){
        const walletOnly=!ranked(s);
        if(!canSubmit||!id||(walletOnly&&(s.mode!=='normal'||s.phase!=='over'||!(s.feathers>0))))return null;
        const ticket=await startTicket;
        if(!ticket)return {rejected:'Старт не подтверждён сервером'};
        const queue=profile.pendingScores;
        if(!queue.some(row=>row.runId===id))profile.savePending([...queue,{runId:id,scoring:3,season,mode:'normal',seed:s.seed,ticket,score:count(s.score),walletOnly,feathers:count(s.feathers),
          dist:count(s.metres),dur:+Number(s.elapsed).toFixed(1),hero:s.hero,stage:count(s.stage)+1,
          coins:count(s.coins),trainingFruit:count(s.trainingFruit),courseFruit:count(s.courseFruit),crevasseCoins:count(s.crevasseCoins),
          gates:count(s.gates),rings:count(s.rings),rules:s.fis?.length||0}]);
        return (await flush()).get(id)||null;
      }
    };
  }
  function featherBalance(d,earned=d.meet?.feathers){
    const uses=Object.values(d.ticketUses||{}).reduce((sum,n)=>sum+n,0);
    return Math.max(0,count(earned)-(Math.max(uses,count(d.confirmedUses))+Object.values(d.payments||{}).filter(v=>v==='feathers').length)*featherPrice);
  }
  function price(d,kind,currency,upgradeItem){
    if(kind==='mag'||kind==='boost')return upgrades[d[kind]];
    if(kind==='helmets'&&d.helmets<3)return helmetPrice;
    if(kind in items&&!d.ownedGear.includes(kind)&&(!currency||currency==='feathers'))return featherPrice;
    const kit=upgradeItem||d.gear[d.hero];
    if(kind==='tune'&&d.ownedGear.includes(kit)&&d.tuning[kit]<2)return upgrades[d.tuning[kit]];
  }
  root.MountainSaves={create,leaderboard,words,missions,upgrades,price,featherBalance,featherPrice,isBonus,season,giftGoal,giftCredit,rideDistance};
})(typeof window==='undefined'?globalThis:window);
