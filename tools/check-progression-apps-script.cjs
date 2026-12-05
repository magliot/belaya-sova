// Exercise the actual Apps Script against an in-memory copy of the original 13-column sheet.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

class Sheet {
  constructor(rows=[]){this.rows=rows;}
  getLastRow(){return this.rows.length;}
  getLastColumn(){return this.rows.reduce((n,r)=>Math.max(n,r.length),0);}
  getMaxColumns(){return Math.max(this.getLastColumn(),26);}
  insertColumnsAfter(){}
  appendRow(row){this.rows.push([...row]);}
  setFrozenRows(){}
  getRange(row,column,height=1,width=1){
    const data=this.rows,missing='',values=()=>Array.from({length:height},(_,y)=>
      Array.from({length:width},(_,x)=>data[row+y-1]?.[column+x-1]??missing));
    function write(table){
      for(const [y,line] of table.entries()){
        const dest=(data[row+y-1]??=[]);
        line.forEach((v,x)=>dest[column+x-1]=v);
      }
    }
    return {getValues:values,getValue:()=>values()[0][0],setValue:v=>write([[v]]),setValues:write,
      setFontWeight(){},createTextFinder(key){return {matchEntireCell(){return this;},matchCase(){return this;},
        findNext:()=>{const i=values().findIndex(line=>line.includes(key));return i<0?null:{getRow:()=>row+i};}};}};
  }
}
const {createHmac}=require('node:crypto');
const properties=new Map(),sheets=new Map(),book={getSheetByName:name=>sheets.get(name),
  insertSheet(name){const sh=new Sheet();sheets.set(name,sh);return sh;},toast(){}};
let locks=0,now=Date.UTC(2026,10,30,3);
const clock=class extends Date{static now(){return now;}};
const ctx=vm.createContext({console,Date:clock,SpreadsheetApp:{getActiveSpreadsheet:()=>book,flush(){}},
  Utilities:{computeHmacSha256Signature:(msg,key)=>Array.from(createHmac('sha256',key).update(msg).digest())},
  LockService:{getScriptLock:()=>({waitLock(){assert.equal(locks++,0);},releaseLock(){assert.equal(--locks,0);}})},
  PropertiesService:{getScriptProperties:()=>({getProperties:()=>({BOT_TOKEN:'isolated-unit-fixture',...Object.fromEntries(properties)}),getProperty:k=>properties.get(k),setProperty:(k,v)=>properties.set(k,v),deleteProperty:k=>properties.delete(k)})},
  ContentService:{MimeType:{JSON:'json'},createTextOutput:text=>({setMimeType:()=>JSON.parse(text)})}});
vm.runInContext(fs.readFileSync(path.join(__dirname,'../server/apps-script/Code.gs'),'utf8'),ctx);
const season=ctx.doGet().season,me={id:571,first_name:'Тест'},rival={id:891,first_name:'Другой'};
const archive=new Sheet([['id','name','username','best'],[me.id,'Старое имя','',1420],[rival.id,'Другой','',1750]]);
const retired=new Sheet([['id','name','username','best','runs'],[me.id,'Новое имя','',9000,120],[737,'Из прошлого сезона','',7000,37]]);
const retiredTickets=new Sheet([['id','count','last','legacy_feathers'],[me.id,8,'old.bonus',170]]);
sheets.set('Игроки',archive);sheets.set('Сезон 2026-11-30',retired);sheets.set('Бонусные билеты',retiredTickets);
ctx.prepareSeason();ctx.prepareSeason();
assert.equal(ctx.readPlayers().length,3);assert.equal(ctx.readPlayers().find(p=>p.id===me.id).name,'Новое имя');
for(const p of ctx.readPlayers())for(const k of ['best','week_best','runs','total_score','collected_fruit','gift_fruit','verified_feathers'])assert.equal(p[k],0,k);
assert.equal(ctx.leaderboard(null,'all').rows.length,0);
const base={mode:'normal',seed:1911,scoring:3,season,hero:'owl',dist:1000,dur:65,coins:35,trainingFruit:35,courseFruit:0,crevasseCoins:0,gates:3,rings:0,rules:1,feathers:0};
const sheetPlayer=()=>ctx.readPlayers().find(p=>p.id===me.id);
let serial=0;
function ride(user,values={},walletOnly=false){
  const b={...base,...values,runId:'season.ride.'+(++serial)};
  b.score=b.dist+3*b.coins+8*b.gates+14*b.rings+25*b.rules;
  b.ticket=ctx.beginRide(user,b).ticket;now+=Math.ceil(b.dur*1000)+1;
  return {b,result:ctx.submitScore(user,b,walletOnly)};
}
assert.throws(()=>ctx.beginRide(me,{...base,runId:'old.client',scoring:2}),/Обнови/);
assert.throws(()=>ctx.beginRide(me,{...base,runId:'old.season',season:'2026-11-30'}),/Обнови/);
for(const mode of ['tubing','sled','review'])assert.throws(()=>ctx.beginRide(me,{...base,runId:'mode.test',mode}),/старт/);
const training=ride(me);assert.equal(training.result.giftFruit,0);assert.equal(training.result.collected,35);
assert.throws(()=>ctx.submitScore(me,{...training.b,season:'2026-11-30'}),/Обнови/);
const forest=ride(me,{dist:4850,dur:260,trainingFruit:12,courseFruit:18,coins:30});
assert.equal(forest.result.giftFruit,0);assert.equal(forest.result.totalScore,training.b.score+forest.b.score);
assert.equal(sheetPlayer().runs,2);assert.equal(ctx.submitScore(me,forest.b).giftFruit,0);assert.equal(sheetPlayer().runs,2);
assert.throws(()=>ctx.submitScore(me,{...training.b,courseFruit:35,trainingFruit:0}),/сбор/);
assert.throws(()=>ctx.submitScore(rival,forest.b),/Старт/);
assert.throws(()=>ctx.submitScore(me,{...forest.b,seed:7}),/Старт/);
assert.throws(()=>ctx.submitScore(me,{...forest.b,score:0}),/разбивка/);
const tooEarly={...forest.b,runId:'timing.test'};tooEarly.ticket=ctx.beginRide(me,tooEarly).ticket;
assert.throws(()=>ctx.submitScore(me,tooEarly),/Время/);
const balance=sheetPlayer().total_score;
const feather=ride(me,{dist:12500,dur:600,feathers:2,rings:2},true);
assert.equal(sheetPlayer().verified_feathers,2);assert.equal(sheetPlayer().total_score,balance);
const paid={season,runId:'bonus.first',mode:'sled',legacyFeathers:28,expectedUses:0,paidGear:['fireboard']};
assert.throws(()=>ctx.bonusPass(me,{...paid,season:'2026-11-30'}),/билет/);
assert.equal(ctx.bonusPass(me,{...paid,legacyFeathers:500}).admitted,false);
ride(me,{dist:15700,dur:800,feathers:28,rings:28},true);
assert.equal(sheetPlayer().verified_feathers,30);assert.equal(sheetPlayer().total_score,balance);
assert.equal(ctx.bonusPass(me,paid).uses,1);assert.equal(ctx.bonusPass(me,paid).uses,1);
assert.equal(ctx.bonusPass(me,{...paid,runId:'other.device'}).admitted,false);
assert.equal(ctx.bonusPass(me,{...paid,runId:'bonus.again',expectedUses:1,mode:'tubing'}).uses,2);
assert.equal(ctx.bonusPass(me,{...paid,runId:'bonus.third',expectedUses:2,legacyFeathers:500}).admitted,false);
for(let i=0;i<25;i++)ride(me,{dist:18500,dur:820,coins:400,trainingFruit:100,courseFruit:300});
const tab=sheets.get('Релиз 2026-11-30');
const map=vm.runInContext('CrateMap',ctx);
function giftBase(user,n){const p=ctx.readPlayers().find(p=>p.id===user.id);tab.getRange(p._row,17).setValue(n);}
function enter(user,lap){
  const payload={season,lap,hero:'owl',runId:'crate.fixture.'+(++serial)};
  const answer=ctx.crateRequest(user,{action:'crateStart',...payload});
  return {...payload,ticket:answer.ticket};
}
function sync(user,run,moves){return ctx.crateRequest(user,{...run,action:'crateSync',moves});}
const progress=user=>ctx.crateRequest(user,{action:'crateState',season});
const loc=(lap,slot)=>[slot,map.location(lap,slot)];
const finishMoves=Array.from({length:9},(_,i)=>[-1,(i+1)*4000]);
const counts=lap=>Array.from({length:9},(_,s)=>map.spots(lap,s,false).length);
assert.equal(counts(1).reduce((a,b)=>a+b),3648);assert.equal(counts(2).reduce((a,b)=>a+b),3627);
giftBase(me,340);
const firstRun=enter(me,1);now+=600000;
assert.equal(sync(me,firstRun,[loc(1,0)]).giftFruit,341);
assert.equal(sync(me,firstRun,[loc(1,0)]).giftFruit,341);
const forestBatch=[finishMoves[0],loc(1,1000)];
assert.equal(sync(me,firstRun,forestBatch).giftFruit,342);
assert.equal(progress(me).unlocked,1);
const incomplete=enter(me,1);now+=1800000;
sync(me,incomplete,finishMoves.slice(0,8));assert.equal(progress(me).unlocked,1);
assert.throws(()=>enter(me,2),/не открыт/);
const secondDevice=enter(me,1);
assert.equal(sync(me,secondDevice,[loc(1,0)]).giftFruit,342);
assert.equal(sync(me,incomplete,[finishMoves[8]]).unlocked,2);
assert.equal(sync(me,incomplete,[finishMoves[8]]).unlocked,2);
const collector={id:737,first_name:'Коллекционер'},runA=enter(collector,1);now+=2100000;
const sequence=[];
for(let stage=0;stage<9;stage++){
  for(let i=stage===1?15:0;i<counts(1)[stage];i++)sequence.push(loc(1,stage*1000+i));
  sequence.push(finishMoves[stage]);
}
for(let p=0;p<sequence.length;p+=96)sync(collector,runA,sequence.slice(p,p+96));
assert.equal(progress(collector).fruit,3633);
const runB=enter(collector,2);now+=1000000;sync(collector,runB,[finishMoves[0]]);
assert.equal(map.remaining(progress(collector).marks,2).carry,15);
const old=enter(collector,1);now+=1000000;sync(collector,old,[finishMoves[0],loc(1,1000)]);
const afterOld=progress(collector).fruit;
assert.equal(sync(collector,runB,[loc(2,1000)]).fruit,afterOld+1);
const slot=1000+Math.floor(counts(2)[1]/counts(1)[1]*2);
sync(collector,runB,[loc(2,slot)]);const afterNew=progress(collector).fruit;
assert.equal(sync(collector,old,[loc(1,1002)]).fruit,afterNew);
for(let i=0;i<20;i++)sync(collector,runB,[loc(2,1000+i)]);
assert.equal(map.remaining(progress(collector).marks,1).fruit,0);
assert(map.remaining(progress(collector).marks,1).feathers>0);
sync(collector,old,[finishMoves[1],finishMoves[2],loc(1,3900)]);
assert.equal(sync(collector,old,[loc(1,3900)]).feathers,1);
giftBase(me,9999);giftBase(rival,9999);
const one=enter(me,1),two=enter(rival,1);now+=600000;
const t=now;
sync(me,one,[loc(1,2)]);sync(rival,two,[loc(1,2)]);assert.equal(now,t);
assert.equal(progress(me).giftFruit,10000);assert.equal(progress(rival).giftFruit,10000);
assert.equal(ctx.readPlayers().filter(p=>p.gift_ready_at).length,1);
const before=sheetPlayer();assert(before.gift_ready_at);
ctx.submitScore(me,training.b);assert.equal(sheetPlayer().runs,before.runs);
const releaseTab='Релиз 2026-11-30',sh=sheets.get(releaseTab),issuedCol=sh.rows[0].indexOf('gift_issued_at')+1;
book.getActiveRange=()=>({getSheet:()=>sh,getNumRows:()=>1,getRow:()=>before._row});sh.getName=()=>releaseTab;
ctx.markSeasonGiftIssued();const issued=sh.getRange(before._row,issuedCol).getValue();assert(issued instanceof Date);
for(let i=0;i<27;i++)ride(me,{dist:18500,dur:820,coins:400,trainingFruit:100,courseFruit:300});
assert.equal(sheetPlayer().gift_fruit,10000);now+=1000;ctx.markSeasonGiftIssued();ride(me);
const afterArchive=sheetPlayer().runs;ctx.submitScore(me,training.b);assert.equal(sheetPlayer().runs,afterArchive);
assert.equal(sheetPlayer().gift_issued_at,issued);assert.equal(+sheetPlayer().gift_ready_at,+before.gift_ready_at);
assert.equal(ctx.leaderboard(me,'all').me.giftIssued,true);
const beforeBonus=sheetPlayer().gift_fruit;
ride(me,{dist:36080,dur:1600,trainingFruit:60,courseFruit:100,crevasseCoins:25,coins:185});
assert.equal(sheetPlayer().gift_fruit-beforeBonus,0);
ride(rival,{dist:38000,dur:1700});
const guest=ctx.doPost({postData:{contents:JSON.stringify({action:'leaderboard',period:'all'})}});
assert.equal(guest.rows[0].score,sheetPlayer().total_score);assert.equal(ctx.leaderboard(rival,'week').me.rank,1);
assert.equal(archive.rows[1][3],1420);assert.equal(retired.rows[1][4],120);assert.equal(retiredTickets.rows[1][3],170);assert.equal(locks,0);
console.log('Season server PASS: archive, ordinary rides add zero to gift, 340 to 341, carry in both directions, physical finish, first-only threshold at identical times, two paid entries across devices, verified feathers');
const replies=[];
ctx.tg=(method,body)=>{replies.push({method,body});return {ok:true};};
assert.equal(ctx.doGet().apiRevision,'2026-12-05a-crate.2');
const emptyUpdate=ctx.doPost({postData:{contents:JSON.stringify({update_id:0})}});
assert.equal(emptyUpdate.error,'unsupported action');
assert.equal(replies.length,0);
ctx.handleUpdate({message:{chat:{type:'private',id:me.id},from:me,text:'/start'}});
assert.equal(replies.length,1);
assert.equal(replies[0].method,'sendMessage');
assert.equal(replies[0].body.chat_id,me.id);
assert.ok(replies[0].body.reply_markup.inline_keyboard.flat().some(b=>b.text.includes('Поддержка игры')));
assert.equal(ctx.configuredOwner(),'');
assert.ok(ctx.leaderboard(me,'all').rows.every(row=>!Object.hasOwn(row,'id')));
console.log('Apps Script VM PASS · public ingress, polling /start, unconfigured owner and private leaderboard identifiers');
const owner=965;
properties.set('BOT_OWNER_ID', String(owner));
ctx.Utilities.formatDate=d=>d.toISOString();
let attempt=true;
ctx.tg=(method,body)=>{
  replies.push({method,body});
  if(attempt && (String(body.text||'').includes('#ПервыйПодарок') || method==='copyMessage'))
    return {ok:false,error_code:429};
  return {ok:true,result:{message_id:1234}};
};
const supportSample={update_id:78,message:{chat:{type:'private',id:me.id},from:me,message_id:310,photo:[{}]}};
const initial=replies.length;
ctx.handleUpdate({...supportSample,message:{...supportSample.message,chat:{type:'group',id:-1}}});
ctx.handleUpdate({...supportSample,message:{...supportSample.message,from:{...me,is_bot:true}}});
assert(!properties.has('SUPPORT_QUEUE_78'));
ctx.handleUpdate(supportSample);ctx.handleUpdate(supportSample);
ctx.deliverOwnerUpdates();
assert.equal(replies.filter(r=>r.method==='copyMessage').length,1);
assert(properties.has('SUPPORT_QUEUE_78'));
attempt=false;now+=180000;ctx.deliverOwnerUpdates();ctx.deliverOwnerUpdates();
assert(!properties.has('SUPPORT_QUEUE_78'));
const messages=replies.slice(initial),gifts=messages.filter(r=>r.body.text?.includes('#ПервыйПодарок'));
assert.equal(gifts.length,2); // failed delivery, successful retry, then silence
assert(gifts.every(r=>r.body.chat_id===owner&&r.body.text.includes(me.first_name)&&r.body.text.includes('ID '+me.id)));
const headers=messages.filter(r=>r.body.text?.includes('#Поддержка'));
assert.equal(headers.length,1);assert.equal(headers[0].body.chat_id,owner);
assert(messages.filter(r=>r.method==='copyMessage').every(r=>r.body.chat_id===owner && r.body.from_chat_id===me.id && r.body.message_id===310));
assert.equal(messages.filter(r=>r.body.text?.includes('доставлено организатору')&&r.body.chat_id===me.id).length,1);
ctx.handleUpdate({update_id:79,message:{chat:{type:'private',id:me.id},from:me,message_id:311,text:'/start support'}});
assert(replies.at(-1).body.text.includes('Поддержка игры'));assert(!properties.has('SUPPORT_QUEUE_79'));
ctx.handleUpdate({update_id:80,message:{chat:{type:'private',id:me.id},from:me,message_id:312,text:'Телефон зависает в лесу'}});
assert(properties.has('SUPPORT_QUEUE_80'));
ctx.handleUpdate({update_id:81,message:{chat:{type:'private',id:me.id},from:me,message_id:313,text:'/gift'}});
assert(!replies.at(-1).body.text.includes('Telegram ID'));
ctx.handleUpdate({update_id:82,message:{chat:{type:'private',id:owner},from:{id:owner},message_id:314,text:'/gift'}});
assert(replies.at(-1).body.text.includes('ID '+me.id));
assert.equal(ctx.firstSeasonGift([{id:2,_row:2,gift_fruit:12000,gift_ready_at:new Date(10000)},{id:1,_row:3,gift_fruit:10000,gift_ready_at:new Date(5000)}]).id,1);
console.log('PASS private support, retries, old winner recovery, first-only delivery, owner-only status');
