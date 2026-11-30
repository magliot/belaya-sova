// Exercise the actual Apps Script against an in-memory copy of the original 13-column sheet.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

class Sheet {
  constructor(rows=[]){this.rows=rows;}
  getLastRow(){return this.rows.length;}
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
        findNext:()=>values().some(line=>line.includes(key))?{}:null};}};
  }
}
const {createHmac}=require('node:crypto');
const properties=new Map(),sheets=new Map(),book={getSheetByName:name=>sheets.get(name),
  insertSheet(name){const sh=new Sheet();sheets.set(name,sh);return sh;},toast(){}};
let locks=0,now=Date.UTC(2026,10,30,3);
const clock=class extends Date{static now(){return now;}};
const ctx=vm.createContext({console,Date:clock,SpreadsheetApp:{getActiveSpreadsheet:()=>book},
  Utilities:{computeHmacSha256Signature:(msg,key)=>Array.from(createHmac('sha256',key).update(msg).digest())},
  LockService:{getScriptLock:()=>({waitLock(){assert.equal(locks++,0);},releaseLock(){assert.equal(--locks,0);}})},
  PropertiesService:{getScriptProperties:()=>({getProperties:()=>({BOT_TOKEN:'isolated-unit-fixture'}),getProperty:k=>properties.get(k),setProperty:(k,v)=>properties.set(k,v)})},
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
assert.equal(forest.result.giftFruit,30);assert.equal(forest.result.totalScore,training.b.score+forest.b.score);
assert.equal(sheetPlayer().runs,2);assert.equal(ctx.submitScore(me,forest.b).giftFruit,30);assert.equal(sheetPlayer().runs,2);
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
const before=sheetPlayer();assert(before.gift_fruit>=10000);assert(before.gift_ready_at);
ctx.submitScore(me,training.b);assert.equal(sheetPlayer().runs,before.runs);
const releaseTab='Релиз 2026-11-30',sh=sheets.get(releaseTab),issuedCol=sh.rows[0].indexOf('gift_issued_at')+1;
book.getActiveRange=()=>({getSheet:()=>sh,getNumRows:()=>1,getRow:()=>before._row});sh.getName=()=>releaseTab;
ctx.markSeasonGiftIssued();const issued=sh.getRange(before._row,issuedCol).getValue();assert(issued instanceof Date);
for(let i=0;i<27;i++)ride(me,{dist:18500,dur:820,coins:400,trainingFruit:100,courseFruit:300});
assert(sheetPlayer().gift_fruit>=20000);now+=1000;ctx.markSeasonGiftIssued();ride(me);
const afterArchive=sheetPlayer().runs;ctx.submitScore(me,training.b);assert.equal(sheetPlayer().runs,afterArchive);
assert.equal(sheetPlayer().gift_issued_at,issued);assert.equal(+sheetPlayer().gift_ready_at,+before.gift_ready_at);
assert.equal(ctx.leaderboard(me,'all').me.giftIssued,true);
const beforeBonus=sheetPlayer().gift_fruit;
ride(me,{dist:36080,dur:1600,trainingFruit:60,courseFruit:100,crevasseCoins:25,coins:185});
assert.equal(sheetPlayer().gift_fruit-beforeBonus,160);
ride(rival,{dist:38000,dur:1700});
const guest=ctx.doPost({postData:{contents:JSON.stringify({action:'leaderboard',period:'all'})}});
assert.equal(guest.rows[0].score,sheetPlayer().total_score);assert.equal(ctx.leaderboard(rival,'week').me.rank,1);
assert.equal(archive.rows[1][3],1420);assert.equal(retired.rows[1][4],120);assert.equal(retiredTickets.rows[1][3],170);assert.equal(locks,0);
console.log('Season server PASS: archive, training 0, forest +30, cumulative score, delayed duplicate, one gift at 10k and after 20k, two paid entries across devices, verified feathers');
const replies=[];
ctx.tg=(method,body)=>{replies.push({method,body});return {ok:true};};
assert.equal(ctx.doGet().apiRevision,'30b-release');
const emptyUpdate=ctx.doPost({postData:{contents:JSON.stringify({update_id:0})}});
assert.equal(emptyUpdate.error,'unsupported action');
assert.equal(replies.length,0);
ctx.handleUpdate({message:{chat:{type:'private',id:me.id},from:me,text:'/start'}});
assert.equal(replies.length,1);
assert.equal(replies[0].method,'sendMessage');
assert.equal(replies[0].body.chat_id,me.id);
assert.ok(replies[0].body.reply_markup.inline_keyboard.length);
assert.equal(ctx.configuredOwner(),'');
assert.ok(ctx.leaderboard(me,'all').rows.every(row=>!Object.hasOwn(row,'id')));
console.log('Apps Script VM PASS · public ingress, polling /start, unconfigured owner and private leaderboard identifiers');
