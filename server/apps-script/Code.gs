/**
 * Белая Сова · Спуск — сервер рекордов на Google Apps Script.
 *
 * Что делает:
 *  - принимает результат заезда из игры (Telegram Mini App) и проверяет подпись Telegram (initData),
 *    поэтому имя и ID игрока подделать нельзя;
 *  - считает очки текущего сезона, недельные рекорды, сбор мандаринов и один подарок на игрока;
 *  - отдаёт таблицу рекордов в игру;
 *  - бот: /start, /top, /alltime, /channel; канал рекордов подключается, когда бота делают админом канала;
 *  - постит в канал нового лидера недели, рекорд игры и итоги прошлой недели.
 *
 * Токен бота хранится в «Свойствах скрипта» (BOT_TOKEN) — его вписывает владелец, в коде его нет.
 */

const GAME_LINK = 'https://t.me/belaya_sovabot/play';
const HERO = { bear: 'Мишаня', owl: 'Сова' };
const SEASON='2026-11-30-release', GIFT_GOAL=10000;
const PLAYER_TAB='Релиз 2026-11-30', RECEIPT_TAB='Заезды '+SEASON, TICKET_TAB='Билеты '+SEASON;
const COLS = ['id', 'name', 'username', 'best', 'best_dist', 'best_hero', 'week', 'week_best', 'week_dist', 'week_hero', 'runs', 'last_submit', 'updated','recent_runs','total_score','collected_fruit','gift_fruit','gift_ready_at','last_finish','verified_feathers','gift_issued_at'];
const MAX_INITDATA_AGE = 7 * 24 * 3600; // сек: игру могут не закрывать долго

// ---------- вход ----------
function doGet() {
  return out({ ok: true, service: 'belaya-sova', apiRevision:'2026-12-05a-crate.2', season:SEASON, giftGoal:GIFT_GOAL, time: new Date().toISOString() });
}

function doPost(e) {
  const raw=e&&e.postData&&e.postData.contents;
  if(typeof raw!=='string'||!raw.length||raw.length>32768)return out({ok:false,error:'bad request'});
  let body;
  try { body=JSON.parse(raw); } catch (err) { return out({ ok:false,error:'bad json' }); }
  if(!body||typeof body!=='object'||Array.isArray(body))return out({ok:false,error:'bad request'});
  try {
    // Bot events come exclusively from getUpdates in the time-based trigger.
    if(body.update_id!==undefined)return out({ok:false,error:'unsupported action'});
    if(body.action==='leaderboard'&&!body.initData)return out(leaderboard(null,body.period));
    const user = verifyInitData(body.initData);
    if (!user) return out({ ok: false, error: 'unauthorized' });
    if (['crateState','crateStart','crateSync'].includes(body.action)) return out(crateRequest(user,body));
    if (body.action === 'begin') return out(beginRide(user,body));
    if (body.action === 'bonusPass') return out(bonusPass(user,body));
    if (body.action === 'feathers') return out(submitScore(user,body,true));
    if (body.action === 'submit') return out(submitScore(user, body));
    if (body.action === 'leaderboard') return out(leaderboard(user, body.period));
    return out({ ok: false, error: 'unknown action' });
  } catch (err) {
    console.error(err && err.stack || err);
    if (!(err && err.userMessage)) logSheet('ошибка: ' + (err && err.message || err));
    return out({ ok: false, permanent:!!(err && err.userMessage), error: err && err.userMessage ? err.userMessage : 'server error' });
  }
}

function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
function userError(msg) { const e = new Error(msg); e.userMessage = msg; return e; }

// ---------- проверка подписи Telegram (https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app) ----------
function token() {
  // имя свойства ищем без учёта пробелов и регистра («BOT_TOKEN », «bot_token»)
  const all = PropertiesService.getScriptProperties().getProperties();
  const key = Object.keys(all).filter(function (k) { return k.replace(/\s/g, '').toUpperCase() === 'BOT_TOKEN'; })[0];
  const raw = key ? all[key] : '';
  // убираем случайные пробелы, переносы строк и кавычки при копировании
  const t = String(raw || '').replace(/[\s"'«»]/g, '');
  if (!t) throw new Error('BOT_TOKEN не задан в свойствах скрипта');
  return t;
}
function hex(bytes) { return bytes.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join(''); }

function verifyInitData(initData) {
  if(typeof initData!=='string'||!initData.length||initData.length>16384)return null;
  const params=Object.create(null);
  try{
    for(const field of initData.split('&')){
      const cut=field.indexOf('=');if(cut<=0)return null;
      const key=decodeURIComponent(field.slice(0,cut));
      if(Object.prototype.hasOwnProperty.call(params,key))return null;
      params[key]=decodeURIComponent(field.slice(cut+1).replace(/\+/g,'%20'));
    }
  }catch(err){return null;}
  const hash = params.hash;
  if(!/^[a-f0-9]{64}$/.test(hash||'')||!/^\d{1,12}$/.test(params.auth_date||''))return null;
  const check = Object.keys(params).filter(function (k) { return k !== 'hash'; }).sort()
    .map(function (k) { return k + '=' + params[k]; }).join('\n');
  const secret = Utilities.computeHmacSha256Signature(token(), 'WebAppData');
  const sig = Utilities.computeHmacSha256Signature(Utilities.newBlob(check).getBytes(), secret);
  const expected=hex(sig);let different=0;
  for(let i=0;i<64;i++)different|=hash.charCodeAt(i)^expected.charCodeAt(i);
  if(different)return null;
  const age=Date.now()/1000-Number(params.auth_date);
  if(age< -60||age>=MAX_INITDATA_AGE)return null;
  try{
    const u=JSON.parse(params.user);
    return u&&Number.isSafeInteger(u.id)&&u.id>0?u:null;
  }catch(err){return null;}
}

// ---------- таблица ----------
function sheet(name, header) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); sh.appendRow(header); sh.setFrozenRows(1); sh.getRange(1, 1, 1, header.length).setFontWeight('bold'); }
  return sh;
}
function playersSheet() { return sheet(PLAYER_TAB, COLS); }
function readPlayers() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(PLAYER_TAB);
  if(!sh)return [];
  const n = sh.getLastRow() - 1;
  if (n <= 0) return [];
  return sh.getRange(2, 1, n, COLS.length).getValues().map(function (r, i) {
    const o = { _row: i + 2 }; COLS.forEach(function (c, j) { o[c] = r[j]; }); return o;
  });
}
function sheetText(value){
  const text=String(value||'');
  return /^\s*=/.test(text)?"'"+text:text;
}
function writePlayer(p) {
  const sh = playersSheet(), row = COLS.map(function (c) {
    if(c==='name'||c==='username')return sheetText(p[c]);
    return p[c] === undefined ? '' : p[c];
  });
  // Fulfilment is edited by the organiser. Ordinary rides never write that cell.
  if (p._row) sh.getRange(p._row, 1, 1, COLS.length-1).setValues([row.slice(0,-1)]); else sh.appendRow(row);
}
function prepareSeason(){
  const lock=LockService.getScriptLock();lock.waitLock(20000);
  try{
    const sh=playersSheet(),flag=SEASON+'_roster';
    if(getSetting(flag)==='done')return;
    const book=SpreadsheetApp.getActiveSpreadsheet();
    const known=new Set(readPlayers().map(p=>String(p.id))),rows=[];
    for(const oldTab of ['Сезон 2026-11-30','Игроки']){
      const archive=book.getSheetByName(oldTab);
      if(!archive||archive.getLastRow()<2)continue;
      for(const [id,name,username] of archive.getRange(2,1,archive.getLastRow()-1,3).getValues()){
        if(!id||known.has(String(id)))continue;
        known.add(String(id));
        const fresh={id,name:sheetText(name),username:sheetText(username),best:0,week_best:0,runs:0,total_score:0,collected_fruit:0,gift_fruit:0,verified_feathers:0};
        rows.push(COLS.map(k=>fresh[k]===undefined?'':fresh[k]));
      }
    }
    if(rows.length)sh.getRange(sh.getLastRow()+1,1,rows.length,COLS.length).setValues(rows);
    setSetting(flag,'done');
  }finally{lock.releaseLock();}
}
function onOpen(){
  prepareSeason();
  SpreadsheetApp.getUi().createMenu('Подарки').addItem('Отметить выдачу для выбранной строки','markSeasonGiftIssued').addToUi();
}
function markSeasonGiftIssued(){
  const book=SpreadsheetApp.getActiveSpreadsheet(), range=book.getActiveRange();
  if(!range||range.getSheet().getName()!==PLAYER_TAB||range.getNumRows()!==1||range.getRow()<2){book.toast('Выбери строку игрока на листе '+PLAYER_TAB);return;}
  const lock=LockService.getScriptLock();lock.waitLock(20000);
  try{
    const row=range.getRow(),sh=range.getSheet(),ready=sh.getRange(row,COLS.indexOf('gift_ready_at')+1).getValue();
    const issued=sh.getRange(row,COLS.indexOf('gift_issued_at')+1);
    if(!ready||issued.getValue()){book.toast(ready?'Выдача уже отмечена':'Порог ещё не достигнут');return;}
    issued.setValue(new Date());book.toast('Выдача подарка отмечена');
  }finally{lock.releaseLock();}
}
function getSetting(k) { return PropertiesService.getScriptProperties().getProperty('S_' + k); }
function setSetting(k, v) { PropertiesService.getScriptProperties().setProperty('S_' + k, String(v)); }
function configuredOwner(){
  const value=String(PropertiesService.getScriptProperties().getProperty('BOT_OWNER_ID')||'').trim();
  return /^[1-9]\d{0,15}$/.test(value)?value:'';
}

// ---------- игра ----------
function weekId(ms) {
  const d = new Date((ms || Date.now()) + 3 * 3600 * 1000); // Москва
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const y = d.getUTCFullYear(), jan4 = new Date(Date.UTC(y, 0, 4));
  const w = 1 + Math.round(((d - jan4) / 86400000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
  return y + '-W' + ('0' + w).slice(-2);
}
function playerName(u) {
  if (u.username) return '@' + u.username;
  return [u.first_name, u.last_name].filter(Boolean).join(' ') || ('Игрок ' + u.id);
}
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

function archivedReceipt(key) {
  const receipts=SpreadsheetApp.getActiveSpreadsheet().getSheetByName(RECEIPT_TAB);
  if(!receipts||receipts.getLastRow()<2)return false;
  return !!receipts.getRange(2,1,receipts.getLastRow()-1,1).createTextFinder(key).matchEntireCell(true).matchCase(true).findNext();
}
function checkSeasonRun(b){
  if(b.scoring!==3||b.season!==SEASON)throw userError('Обнови игру для нового общего зачёта');
  if(b.mode!=='normal'||!['bear','owl'].includes(b.hero)||!Number.isSafeInteger(b.seed)||b.seed<0||b.seed>2147483647||
    typeof b.runId!=='string'||!/^[a-zA-Z0-9.-]{8,80}$/.test(b.runId))throw userError('Некорректный старт');
}
function rideSignature(user,b,start){
  return hex(Utilities.computeHmacSha256Signature(['season-ride',SEASON,user.id,b.runId,b.mode,b.hero,b.seed,start].join('|'),token()));
}
function beginRide(user,b){
  checkSeasonRun(b);
  const start=Date.now();
  return {ok:true,ticket:start+'.'+rideSignature(user,b,start)};
}
function validateHarvest(b){
  // Count the training section again on every 36 km lap. Allow for the varying pickup reach at a boundary.
  const complete=Math.floor(b.dist/36000),local=b.dist%36000;
  const training=complete*4000+Math.min(4000,local), outside=b.dist-training;
  if(b.trainingFruit+b.courseFruit+b.crevasseCoins!==b.coins||b.trainingFruit>training/2+6||
    b.courseFruit>(b.dist>=3990?outside/2+6:0)||b.crevasseCoins>(complete*4000+Math.max(0,local-32000))/2+1||
    b.crevasseCoins%5!==0)throw userError('Неверный сбор на участках');
}
function validateResultFields(b) {
  checkSeasonRun(b);
  const {score,dist,dur,hero}=b;
  const fields=['score','dist','coins','trainingFruit','courseFruit','crevasseCoins','gates','rings','rules','feathers'];
  if(typeof b.runId!=='string'||!/^[a-zA-Z0-9.-]{8,80}$/.test(b.runId)||!fields.every(k=>Number.isSafeInteger(b[k])&&b[k]>=0)
    ||!Number.isFinite(dur)||dur<=0||!['bear','owl'].includes(hero)
    ||b.rules>10||b.coins>dist+10||b.gates+b.rings>dist/2+3
    ||score!==dist+3*b.coins+8*b.gates+14*b.rings+25*b.rules)throw userError('Неверная разбивка очков');
  if (dist > dur*65+20) throw userError('Слишком быстро');
  validateHarvest(b);
  const parkMetres=4000*Math.floor(dist/36000)+Math.max(0,Math.min(4000,dist%36000-12000));
  if(b.feathers>Math.floor(parkMetres/70)+Number(parkMetres>0))throw userError('Неверный сбор перьев');
}
function checkedStart(user,b){
  const parts=/^(\d{13})\.([a-f0-9]{64})$/.exec(b.ticket||'');
  if(!parts||parts[2]!==rideSignature(user,b,parts[1]))throw userError('Старт этого заезда не подтверждён');
  return Number(parts[1]);
}

function bonusPass(user,b){
  const kits=['fireboard','carveSkis','orangeHelmet','pinkGoggles'];
  if(b.season!==SEASON||!['tubing','sled'].includes(b.mode)||!/^[a-zA-Z0-9.-]{8,80}$/.test(b.runId||'')||
    !Number.isSafeInteger(b.expectedUses)||b.expectedUses<0||
    !Array.isArray(b.paidGear)||b.paidGear.length>kits.length||b.paidGear.some(k=>!kits.includes(k)))throw userError('Неверный билет');
  const lock=LockService.getScriptLock();lock.waitLock(20000);
  try{
    const sh=sheet(TICKET_TAB,['id','оплаченных заездов','последний билет','покупки за перья']);
    const size=sh.getLastRow()-1,rows=size?sh.getRange(2,1,size,4).getValues():[];
    const at=rows.findIndex(row=>String(row[0])===String(user.id)),row=rows[at];
    const used=row?Number(row[1]):0;
    if(row&&row[2]===b.runId)return {ok:true,admitted:true,uses:used};
    const paid=new Set([...(row&&row[3]?String(row[3]).split(','):[]),...b.paidGear]);
    const player=readPlayers().find(p=>String(p.id)===String(user.id));
    const budget=Number(player&&player.verified_feathers||0)-(paid.size+used)*10;
    const admitted=used===b.expectedUses&&budget>=10;
    const next=[user.id,used+Number(admitted),admitted?b.runId:(row?row[2]:''),Array.from(paid).join(',')];
    if(row)sh.getRange(at+2,1,1,4).setValues([next]);else sh.appendRow(next);
    return {ok:true,admitted,uses:next[1],reason:admitted?'':used!==b.expectedUses?'Баланс обновлён. Выбери спуск ещё раз.':'Для заезда нужно 10 подтверждённых перьев.'};
  }finally{lock.releaseLock();}
}
function submitScore(user, b,walletOnly) {
  validateResultFields(b);
  if(walletOnly&&!b.feathers)throw userError('Нет перьев для сохранения');
  const {score,dist,dur,hero}=b;
  const start=checkedStart(user,b),end=start+Math.round(dur*1000);

  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    rolloverWeek();
    const now = Date.now(), wk = weekId(now), all = readPlayers();
    let p = all.filter(function (x) { return String(x.id) === String(user.id); })[0];
    const recent=p&&p.recent_runs?String(p.recent_runs).split(','):[];
    if(recent.indexOf(b.runId)>=0||(recent.length>=32&&archivedReceipt(user.id+':'+b.runId))){
      return {ok:true,...seasonTotals(p),rank:(leaderboard(user,'all').me||{}).rank,weekRank:(leaderboard(user,'week').me||{}).rank,best:p.best};
    }
    // Round-trip time for the asynchronous start request can exceed a frame on mobile.
    if(start>now||end>now+12000||start<Number(p&&p.last_finish||0))throw userError('Время заезда не подтверждено');
    const prevBest = p ? Number(p.best) || 0 : 0;
    const prevWeek = p && p.week === wk ? Number(p.week_best) || 0 : 0;
    const points=walletOnly?0:score;
    const newBest = points > prevBest, newWeek = points > prevWeek;
    const leaderBefore = Number(getSetting(SEASON+'_leader_' + wk) || 0);
    const giftFruit=Number(p&&p.gift_fruit||0);
    const np = {
      _row: p ? p._row : 0, id: user.id, name: playerName(user), username: user.username || '',
      best: Math.max(prevBest, points),
      best_dist: newBest ? dist : (p ? p.best_dist : 0), best_hero: newBest ? hero : (p ? p.best_hero : ''),
      week: wk, week_best: Math.max(prevWeek, points),
      week_dist: newWeek ? dist : (p && p.week === wk ? p.week_dist : 0), week_hero: newWeek ? hero : (p && p.week === wk ? p.week_hero : ''),
      runs: (p ? Number(p.runs) || 0 : 0) + Number(!walletOnly), last_submit: now, updated: new Date(now),
      recent_runs:recent.concat([b.runId]).slice(-32).join(','),
      total_score:Number(p&&p.total_score||0)+points,collected_fruit:Number(p&&p.collected_fruit||0)+(walletOnly?0:b.trainingFruit+b.courseFruit),
      verified_feathers:Number(p&&p.verified_feathers||0)+b.feathers,
      gift_fruit:giftFruit,gift_ready_at:(p&&p.gift_ready_at)||'',
      last_finish:Math.min(end,now),gift_issued_at:p&&p.gift_issued_at||'',
    };
    // Archive before evicting the oldest in-row receipt. A failed sheet write can be retried under the same lock.
    if(recent.length>=32){
      const key=user.id+':'+recent[0];
      if(!archivedReceipt(key))sheet(RECEIPT_TAB,['player:run']).appendRow([key]);
    }
    writePlayer(np);
    if (p) Object.assign(p, np); else all.push(np);
    const rank = 1 + all.filter(function (x) { return Number(x.total_score) > np.total_score; }).length;
    const weekRank = 1 + all.filter(function (x) { return x.week === wk && Number(x.week_best) > np.week_best; }).length;

    if (newWeek && weekRank === 1 && score > leaderBefore) {
      setSetting(SEASON+'_leader_' + wk, score);
      const allTime = Number(getSetting(SEASON+'_record') || 0);
      if (score > allTime) setSetting(SEASON+'_record', score);
      const head = score > allTime ? '🏆 <b>НОВЫЙ РЕКОРД ИГРЫ!</b>' : '⛷ <b>Новый лидер недели!</b>';
      postToChannel(head + '\n\n<b>' + esc(np.name) + '</b> — ' + score + ' очков\n' + dist + ' м · ' + HERO[hero] + '\n\nСможешь обогнать?');
    }
    return { ok: true, ...seasonTotals(np), best: np.best, weekBest: np.week_best, rank: rank, weekRank: weekRank, newBest: newBest, newWeek: newWeek, name: np.name };
  } finally { lock.releaseLock(); }
}

// IDs and lap marks are written with the balance in one Sheets operation under the same lock as ordinary rides.
const CRATE_META=22, CRATE_MARKS=25, CRATE_SESSIONS='Старты гонки '+SEASON;
function crateData(sh,p){
  if(!p||sh.getLastColumn()<CRATE_META)return {unlocked:1,fruit:0,feathers:0,marks:[]};
  const cells=sh.getRange(p._row,CRATE_META,1,sh.getLastColumn()-CRATE_META+1).getValues()[0];
  return {unlocked:Number(cells[0])||1,fruit:Number(cells[1])||0,feathers:Number(cells[2])||0,
    marks:cells.slice(3,3+(Number(cells[0])||1)).map(v=>String(v||'').replace(/^m/,''))};
}
function crateReply(p,data){
  return {ok:true,season:SEASON,unlocked:data.unlocked,fruit:data.fruit,feathers:data.feathers,marks:data.marks,
    giftFruit:Number(p&&p.gift_fruit)||0,giftIssued:!!(p&&p.gift_issued_at),verifiedFeathers:Number(p&&p.verified_feathers)||0};
}
function crateRequest(user,b){
  if(b.season!==SEASON)throw userError('Обнови версию гонки');
  const lock=LockService.getScriptLock();lock.waitLock(20000);
  try{
    const sh=playersSheet(),n=sh.getLastRow()-1;
    const ids=n?sh.getRange(2,1,n,1).getValues():[];
    const index=ids.findIndex(r=>String(r[0])===String(user.id));
    let p;
    if(index>=0){
      p={_row:index+2};
      const cells=sh.getRange(p._row,1,1,COLS.length).getValues()[0];
      COLS.forEach((field,i)=>p[field]=cells[i]);
    }
    const data=crateData(sh,p);
    if(b.action==='crateState')return crateReply(p,data);
    if(!Number.isSafeInteger(b.lap)||b.lap<1||b.lap>data.unlocked||!['owl','bear'].includes(b.hero)||
      typeof b.runId!=='string'||!/^[a-zA-Z0-9.-]{8,80}$/.test(b.runId))throw userError('Этот круг ещё не открыт');
    const ticketData={runId:b.runId,hero:b.hero,seed:1911,mode:'crate.'+b.lap};
    const sessions=sheet(CRATE_SESSIONS,['игрок:старт','начало','этап','круг','герой']);
    const key=user.id+':'+b.runId;
    const match=sessions.getLastRow()>1?sessions.getRange(2,1,sessions.getLastRow()-1,1)
      .createTextFinder(key).matchEntireCell(true).matchCase(true).findNext():null;
    let row=match?match.getRow():0;
    if(b.action==='crateStart'){
      if(!row){sessions.appendRow([key,Date.now(),0,b.lap,b.hero]);row=sessions.getLastRow();}
      else{const original=sessions.getRange(row,4,1,2).getValues()[0];
        if(Number(original[0])!==b.lap||original[1]!==b.hero)throw userError('У этого старта другие параметры');}
      const start=Number(sessions.getRange(row,2).getValue());
      return {...crateReply(p,data),ticket:start+'.'+rideSignature(user,ticketData,start)};
    }
    const start=checkedStart(user,{...ticketData,ticket:b.ticket});
    if(!row||!Array.isArray(b.moves)||!b.moves.length||b.moves.length>128)throw userError('Некорректная запись гонки');
    const session=sessions.getRange(row,2,1,2).getValues()[0];
    if(start!==Number(session[0]))throw userError('Старт гонки не подтверждён');
    let stage=Number(session[1])||0,fruit=0,feathers=0,finish=false;
    const now=Date.now(),maxDistance=(now-start)*.065+25;
    for(const move of b.moves){
      if(!Array.isArray(move)||move.length!==2)throw userError('Некорректный подбор');
      const [slot,d]=move;
      if(!Number.isSafeInteger(d)||d<0||d>36000||d>maxDistance)throw userError('Дистанция не подтверждена');
      if(slot===-1){
        const reached=d/4000;
        if(!Number.isInteger(reached)||reached<1||reached>9||reached>stage+1)throw userError('Пропущен этап');
        stage=Math.max(stage,reached);finish=finish||reached===9;continue;
      }
      const at=CrateMap.location(b.lap,slot);
      if(at===null||Math.abs(at-d)>20||at>(stage+1)*4000+20)throw userError('Подбор за пределами участка');
      const delta=CrateMap.collect(data.marks,b.lap,slot);fruit+=delta.fruit;feathers+=delta.feathers;
    }
    if(fruit||feathers||finish&&data.unlocked===b.lap){
      if(!p){
        p={id:user.id,name:playerName(user),username:user.username||'',_row:0};
        writePlayer(p);p._row=sh.getLastRow();
      }
      data.fruit+=fruit;data.feathers+=feathers;
      data.unlocked=Math.max(data.unlocked,b.lap+Number(finish));
      p.gift_fruit=(Number(p.gift_fruit)||0)+fruit;
      p.collected_fruit=(Number(p.collected_fruit)||0)+fruit;
      p.verified_feathers=(Number(p.verified_feathers)||0)+feathers;
      if(p.gift_fruit>=GIFT_GOAL&&p.gift_fruit-fruit<GIFT_GOAL&&!p.gift_ready_at&&!firstSeasonGift(readPlayers())){
        // Identity comes from signed Telegram data. The owner can recognise the winner even if their handle changes.
        setSetting(SEASON+'_winner_name_'+user.id,[user.first_name,user.last_name].filter(Boolean).join(' ')||playerName(user));
        p.gift_ready_at=new Date(now);
      }
      const width=CRATE_MARKS-1+data.marks.length;
      if(width>sh.getMaxColumns())sh.insertColumnsAfter(sh.getMaxColumns(),width-sh.getMaxColumns());
      if(sh.getLastColumn()<CRATE_META)sh.getRange(1,CRATE_META,1,3).setValues([['открытый круг','уникальные мандарины','перья гонки']]);
      // Start at collected_fruit. Issuance is read under this lock, also taken by markSeasonGiftIssued.
      const values=[p.collected_fruit,p.gift_fruit,p.gift_ready_at||'',p.last_finish||'',p.verified_feathers,p.gift_issued_at||'',
        data.unlocked,data.fruit,data.feathers,...Array.from(data.marks,m=>'m'+(m||''))];
      sh.getRange(p._row,16,1,values.length).setValues([values]);
    }
    if(stage!==Number(session[1]))sessions.getRange(row,3).setValue(stage);
    SpreadsheetApp.flush();
    return crateReply(p,data);
  }finally{lock.releaseLock();}
}

function topRows(period, limit) {
  const wk = weekId(), all = readPlayers();
  const rows = period === 'crate' ? all.filter(p=>Number(p.gift_fruit)>0).sort((a,b)=>b.gift_fruit-a.gift_fruit||a._row-b._row) : period === 'week'
    ? all.filter(function (x) { return x.week === wk && Number(x.week_best) > 0; }).sort(function (a, b) { return b.week_best - a.week_best; })
    : all.filter(function (x) { return Number(x.total_score) > 0 || Number(x.gift_fruit)>0; }).sort(function (a, b) { return b.total_score - a.total_score || b.gift_fruit-a.gift_fruit; });
  return { all: all, rows: rows, top: rows.slice(0, limit || 20) };
}

function seasonTotals(p){
  return {totalScore:Number(p.total_score)||0,collected:Number(p.collected_fruit)||0,giftFruit:Number(p.gift_fruit)||0,
    giftGoal:GIFT_GOAL,giftReady:!!p.gift_ready_at,giftIssued:!!p.gift_issued_at,verifiedFeathers:Number(p.verified_feathers)||0};
}
function leaderboard(user, period) {
  period = period === 'crate' ? 'crate' : period === 'all' ? 'all' : 'week';
  const t = topRows(period, 20), wk = weekId();
  const pick = function (p) {
    if(period==='crate')return {s:Number(p.gift_fruit)||0,d:0,h:''};
    return period === 'week' ? { s: Number(p.week_best), d: p.week_dist, h: p.week_hero } : { s: Number(p.total_score), d: p.best_dist, h: p.best_hero };
  };
  let me = null;
  const mine = user && t.rows.filter(function (x) { return String(x.id) === String(user.id); })[0];
  if (mine) { const v = pick(mine); me = { ...seasonTotals(mine), score: v.s, rank: 1 + t.rows.filter(function (x) { return pick(x).s > v.s; }).length }; }
  return {
    ok: true, season:SEASON,giftGoal:GIFT_GOAL, period: period, week: wk, me: me,
    rows: t.top.map(function (p) { const v = pick(p); return { name: p.name, score: v.s, collected:Number(p.collected_fruit)||0, giftFruit:Number(p.gift_fruit)||0,dist: Number(v.d) || 0, hero: v.h }; }),
  };
}

// Смена недели: итоги прошлой недели в канал (один раз)
function rolloverWeek() {
  const wk = weekId(), prev = getSetting(SEASON+'_week');
  if (prev === wk) return;
  setSetting(SEASON+'_week', wk);
  if (!prev) return;
  const rows = readPlayers().filter(function (x) { return x.week === prev && Number(x.week_best) > 0; })
    .sort(function (a, b) { return b.week_best - a.week_best; }).slice(0, 3);
  if (!rows.length) return;
  const medal = ['🥇', '🥈', '🥉'];
  postToChannel('🏁 <b>Итоги недели ' + prev.split('-W')[1] + '</b>\n\n' + rows.map(function (p, i) {
    return medal[i] + ' <b>' + esc(p.name) + '</b> — ' + p.week_best + ' очков (' + p.week_dist + ' м, ' + (HERO[p.week_hero] || '') + ')';
  }).join('\n') + '\n\nНовая неделя началась — рекорды недели обнулены. Кто будет первым?');
}

// ---------- Telegram Bot API ----------
// убрать токен бота из любого текста (ошибки UrlFetch содержат полный адрес запроса)
function redact(s) { return String(s).replace(/bot\d+:[A-Za-z0-9_-]+/g, 'bot***').replace(/\d{6,}:[A-Za-z0-9_-]{20,}/g, '***'); }
function tg(method, params) {
  let r;
  try {
    r = UrlFetchApp.fetch('https://api.telegram.org/bot' + token() + '/' + method, {
      method: 'post', contentType: 'application/json', payload: JSON.stringify(params), muteHttpExceptions: true,
    });
  } catch (e) { throw new Error(redact(e && e.message || e)); }
  const j = JSON.parse(r.getContentText() || '{}');
  if (!j.ok) { console.warn(method + ' failed: ' + r.getContentText()); logSheet(method + ': ' + (j.description || r.getResponseCode())); }
  return j;
}
// Журнал ошибок на отдельном листе таблицы (последние ~200 строк), без секретов
function logSheet(msg) {
  try {
    const sh = sheet('Журнал', ['время', 'событие']);
    sh.appendRow([new Date(), redact(msg).slice(0, 500)]);
    if (sh.getLastRow() > 220) sh.deleteRows(2, sh.getLastRow() - 200);
  } catch (e) { console.warn('log failed', e); }
}
// ---------- бот без вебхука: Apps Script отвечает на POST перенаправлением 302, Telegram считает это ошибкой
// и копит очередь. Поэтому сообщения бота забираем сами раз в минуту (триггер по времени).
// Called by the minute trigger under the same lock as player writes.
// gift_ready_at records the first crossing; later runs and gift issuance preserve it.
function firstSeasonGift(players) {
  return players.filter(p => p.gift_ready_at && Number(p.gift_fruit) >= GIFT_GOAL)
    .sort((a,b) => new Date(a.gift_ready_at) - new Date(b.gift_ready_at) || a._row - b._row)[0];
}
function giftOwnerText(p) {
  const handle=p.username?'@'+String(p.username).replace(/^@/,''):'';
  const name=[getSetting(SEASON+'_winner_name_'+p.id)||String(p.name||''),handle].filter((v,i,a)=>v&&a.indexOf(v)===i).join(' · ')||'Игрок';
  return '🎁 #ПервыйПодарок · первый игрок сезона с 10 000 зачётных мандаринов\n' +
    name + ' · Telegram ID ' + p.id + '\n' +
    'Порог достигнут ' + Utilities.formatDate(new Date(p.gift_ready_at),'Asia/Sakhalin','dd.MM.yyyy HH:mm:ss') +
    ' (Сахалин). Сейчас в ящике: ' + p.gift_fruit + '.\n' +
    (p.gift_issued_at ? 'Выдача уже отмечена.' : 'После вручения отметь выдачу в таблице рекордов.');
}
function notifyFirstGift(owner) {
  const sentKey = SEASON + '_first_gift_sent_' + owner;
  if (getSetting(sentKey)) return;
  const winner = firstSeasonGift(readPlayers());
  if (!winner) return;
  const sent = tg('sendMessage', {chat_id:Number(owner),text:giftOwnerText(winner)});
  if (sent.ok) setSetting(sentKey, winner.id);
}

// Keep only references to private messages. The public leaderboard never reads this queue.
const SUPPORT_PREFIX = 'SUPPORT_QUEUE_';
function queueSupport(updateId, message) {
  const props = PropertiesService.getScriptProperties();
  const key = SUPPORT_PREFIX + updateId;
  if (props.getProperty(key)) return;
  props.setProperty(key, JSON.stringify({
    chat:message.chat.id, message:message.message_id, label:([message.from.first_name,message.from.last_name].filter(Boolean).join(' ')+(message.from.username?' @'+message.from.username:'')).trim()||playerName(message.from), attempts:0
  }));
}
function deliverSupport(owner, now) {
  const props = PropertiesService.getScriptProperties(), all = props.getProperties();
  const jobs = Object.keys(all).filter(k => k.startsWith(SUPPORT_PREFIX))
    .sort((a,b) => Number(a.slice(SUPPORT_PREFIX.length))-Number(b.slice(SUPPORT_PREFIX.length)));
  let processed = 0;
  for (const key of jobs) {
    const job = JSON.parse(all[key]);
    if (job.next > now) continue;
    if (++processed > 4) break;
    const number = key.slice(SUPPORT_PREFIX.length);
    try {
      if (!job.header) {
        const sent = tg('sendMessage', {chat_id:Number(owner), text:
          '🛠 #Поддержка · обращение №' + number + '\nОт: ' + job.label + ' · Telegram ID ' + job.chat});
        if (!sent.ok) throw Error(sent.description || 'Уведомление не доставлено');
        job.header = sent.result.message_id;
        props.setProperty(key,JSON.stringify(job));
      }
      if(!job.delivered){
      const copy = tg('copyMessage', {chat_id:Number(owner),from_chat_id:job.chat,message_id:job.message,
        reply_parameters:{message_id:job.header,allow_sending_without_reply:true}});
      if (!copy.ok) {
        if (copy.error_code !== 400) throw Error(copy.description || 'Сообщение не доставлено');
        // Telegram can refuse to copy a deleted or unsupported message.
        const notice = tg('sendMessage',{chat_id:Number(owner),text:'Содержимое обращения №' + number +
          ' скопировать не удалось. Игроку предложено отправить описание текстом.'});
        if (!notice.ok) throw Error(notice.description || 'Ошибка доставки');
      }
      job.delivered=copy.ok?'ok':'unavailable';props.setProperty(key,JSON.stringify(job));
      }
      const ack=tg('sendMessage',{chat_id:job.chat,text:job.delivered==='ok' ?
        'Обращение №' + number + ' доставлено организатору.' :
        'Telegram не передал содержимое. Отправь, пожалуйста, описание проблемы обычным сообщением.'});
      if(!ack.ok&&ack.error_code!==403)throw Error(ack.description||'Ответ игроку временно не доставлен');
      props.deleteProperty(key);
    } catch (e) {
      // A retry resumes at the first unconfirmed delivery (header, content, or acknowledgement).
      if (props.getProperty(key)) {
        job.attempts++;
        job.next = now + Math.min(60, Math.pow(2,Math.min(job.attempts,6))) * 60000;
        props.setProperty(key,JSON.stringify(job));
      }
      logSheet('Поддержка №' + number + ': ' + (e.message || e));
    }
  }
}
function deliverOwnerUpdates() {
  const owner = configuredOwner();
  if (!owner) return;
  try { notifyFirstGift(owner); } catch (e) { logSheet('Первый подарок: ' + e.message); }
  deliverSupport(owner, Date.now());
}

function pollUpdates() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    let offset = Number(getSetting('offset') || 0);
    const r = tg('getUpdates', { offset: offset, timeout: 0, limit: 50, allowed_updates: ['message', 'my_chat_member'] });
    if (r.ok && r.result) for (const u of r.result) {
      try { handleUpdate(u); } catch (e) { logSheet('update ' + u.update_id + ': ' + (e.message || e)); break; }
      offset = u.update_id + 1;
      setSetting('offset', offset);
    }
    deliverOwnerUpdates();
  } finally { lock.releaseLock(); }
}

/** Запустить один раз: отключает вебхук и включает опрос Telegram каждую минуту. */
function setupPolling() {
  const d = tg('deleteWebhook', { drop_pending_updates: false });
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'pollUpdates') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('pollUpdates').timeBased().everyMinutes(1).create();
  playersSheet();
  pollUpdates();
  console.log('Вебхук отключён: ' + JSON.stringify(d) + '\nОпрос Telegram включён: раз в минуту (функция pollUpdates).');
}

/** Очистить лист «Журнал» (например, если туда попало что-то лишнее). */
function clearLog() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Журнал');
  if (sh && sh.getLastRow() > 1) sh.deleteRows(2, sh.getLastRow() - 1);
  console.log('Журнал очищен');
}

/** Диагностика бота: состояние вебхука у Telegram (без токена). */
function diag() {
  const me = tg('getMe', {}), w = tg('getWebhookInfo', {});
  const r = w.result || {};
  console.log('Бот: ' + (me.ok ? '@' + me.result.username : 'нет доступа') +
    '\nВебхук: ' + (r.url === WEBAPP_URL ? 'на этот скрипт' : (r.url ? 'ДРУГОЙ адрес' : 'не установлен (работает опрос)')) +
    '\nТриггеры опроса: ' + ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === 'pollUpdates'; }).length +
    '\nОжидают доставки: ' + r.pending_update_count +
    '\nПоследняя ошибка: ' + (r.last_error_message || 'нет') + (r.last_error_date ? ' (' + new Date(r.last_error_date * 1000) + ')' : ''));
}
const PLAY = { inline_keyboard: [[{ text: '⛷ Играть', url: GAME_LINK }]] };
const PRIVATE_MENU = { inline_keyboard: [PLAY.inline_keyboard[0], [{text:'🛠 Поддержка игры',url:'https://t.me/belaya_sovabot?start=support'}]] };
function postToChannel(text) {
  const owner=configuredOwner(),ch=getSetting('channel');
  if(!owner||owner!==getSetting('owner')||!ch)return;
  tg('sendMessage', { chat_id: Number(ch), text: text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, reply_markup: PLAY });
}

function topText(period) {
  const t = topRows(period, 10).top;
  if (!t.length) return period === 'week' ? 'На этой неделе ещё никто не катался — будь первым!' : 'Рекордов пока нет — будь первым!';
  const medal = ['🥇', '🥈', '🥉'];
  return t.map(function (p, i) {
    if(period==='all')return (medal[i]||(i+1)+'.')+' <b>'+esc(p.name)+'</b> — '+p.total_score+' очк. · 🍊 '+p.collected_fruit;
    const s=p.week_best,d=p.week_dist,h=p.week_hero;
    return (medal[i] || (i + 1) + '.') + ' <b>' + esc(p.name) + '</b> — ' + s + ' (' + d + ' м, ' + (HERO[h] || '') + ')';
  }).join('\n');
}

function handleUpdate(u) {
  const m = u.message;
  if (m && m.chat && m.chat.type === 'private' && m.from && !m.from.is_bot) {
    const text = (m.text || '').trim();
    const cmd = text.split(/[\s@]/)[0].toLowerCase();
    const reply = function (text) { tg('sendMessage', { chat_id: m.chat.id, text: text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, reply_markup: PRIVATE_MENU }); };
    if (cmd === '/top' || cmd === '/week') return reply('🏆 <b>Рекорды недели</b>\n\n' + topText('week'));
    if (cmd === '/alltime') return reply('🏆 <b>Очки сезона</b>\n\n' + topText('all'));
    if (cmd === '/channel') {
      const owner = configuredOwner(), ch = getSetting('channel');
      if (owner && String(m.from.id) === owner) return reply(ch ? 'Рекорды отправляются в канал (id ' + ch + ').' : 'Канал не подключён.');
      return reply('Чтобы рекорды публиковались в канале, добавьте этого бота администратором канала (с правом публиковать сообщения).');
    }
    if (cmd === '/gift' && String(m.chat.id) === configuredOwner()) {
      const first = firstSeasonGift(readPlayers());
      return reply(first ? esc(giftOwnerText(first)) : 'Пока никто не набрал 10 000 зачётных мандаринов. Я напишу сюда, когда появится первый игрок.');
    }
    if ((cmd === '/support' && !/\s+\S/.test(text)) || /^\/start(?:@\w+)?\s+support$/i.test(text))
      return reply('🛠 <b>Поддержка игры</b>\n\nОпиши проблему следующим сообщением. Можно приложить скриншот или видео. Если игра вылетает, укажи модель телефона и на каком участке это произошло. Сообщение получит организатор лично.');
    if ((!cmd.startsWith('/') || cmd === '/support') &&
        (text || m.photo || m.video || m.document || m.voice || m.audio || m.animation || m.video_note || m.sticker)) {
      if (!Number.isSafeInteger(u.update_id) || !Number.isSafeInteger(m.message_id)) return;
      queueSupport(u.update_id,m);
      return;
    }
    return reply('⛷ <b>Белая Сова · Спуск</b>\n\nКатайся за Мишаню или Сову, проходи ворота, делай трюки и изучай 10 правил FIS. В «Гонке за ящиком» первый игрок, собравший 10 000 уникальных мандаринов, получает подарок.\n\n/top — рекорды недели\n/alltime — общий счёт сезона\n/support — написать организатору лично');
  }
  const cm = u.my_chat_member;
  if (cm && cm.chat && cm.chat.type === 'channel' && cm.from) {
    const owner=configuredOwner(),st=cm.new_chat_member&&cm.new_chat_member.status;
    if(!owner||String(cm.from.id)!==owner)return;
    if (st === 'administrator') {
      setSetting('channel', cm.chat.id);
      setSetting('owner',owner);
      tg('sendMessage', { chat_id: cm.chat.id, parse_mode: 'HTML', reply_markup: PLAY,
        text: '⛷ <b>Белая Сова · Спуск</b>\n\nСюда будут приходить новые лидеры недели, рекорды игры и итоги каждой недели.' });
    } else if (String(getSetting('channel')) === String(cm.chat.id)) {
      setSetting('channel', '');
    }
  }
}

// ---------- запускается вручную из редактора один раз ----------
/** После «Развертывания» как веб-приложения: подключает бота к скрипту (вебхук). */
// рабочий адрес веб-приложения (Развертывание → Управление развертываниями → URL, заканчивается на /exec)
const WEBAPP_URL = 'https://script.google.com/macros/s/AKfycbxlD0YW9fFAhinQsr-02Vc9q-9yOeSoD6yPyqhnQ9tsQvtBzepwTKftBhqW-54bHxvT/exec';

function setupWebhook() {
  throw new Error('Для этого бота используется setupPolling в редакторе Apps Script.');
}

// BEGIN GENERATED CRATE MAP
// Generated from Unity seed 1911 by tools/sync-crate-layout.cjs
var CrateLayoutData=[[["QDDVEEDOEDbEDEiBfTEDdEnBTEEEYEDLDEmBEDLEDgBDEDSEDEYEEDSEDXDciBEESEEEiBXDDEOEaxBWEbDDEbSDEDbDEDaEEVEEEeLDwBXEUDEDaDjBSEfDfEEEMEDYEEFTEDgBESEgBlCDXDEEaEDcXoBEPDDEfENoBEDENDEDdEEeUEEcDEEPEDDeEXEEETEEDPEgBEDkBXEDTEDEWkBffEEQEEERDEgBEENEDEeEEDYZEEEPEDbEETEeEEEREEETEDDaEEbiBEEUDagBEEEOEDEeDDOEEDWlCeEEREkBEDSEDWmBEcDEdahBDDDbQDDbEEVDDDdDZDeEEeEiBcgBDPiBEEEbE",""],["KEEMbbEbuBEENDDUYEEEVDNEgBXUEEREEOEEQcDEDUXETEEWDMEcDEMDEDOEDEUDYDERDZYREDDQDEDREcEUDMEWbEEESDTEEVTDEVEPEYDDEXEXNDcDERETDYDwBESDDERDTEEEMcDXDERbXDEcTESEDUUEEEWQbERDDEVDDSEEOEDWEDNDEEWENEEaDSEEMEEDTEQEEEQdEYaOEESEEVEDMEfENEUDEDPDDDRDEPEXEYDEOYEEEYEMEEEMEESEDEREETEENDDDRDSEEENDEbEOEEREEERUDbDWVDbEEKiBWDEWDMEXDYDcREDSEEEL1BDEdUEVEXDPEVZEYDXXDESEDPaEDEMEEEMEDDPEeDNeDaQEEEPDEEQVEE",""],["PTvBaEQDDVEMaZDPEUEEoBEEDLEEDTDDLDDEUDQDEDUDNEgCEEEPEDTEZOEDEODEODEQEEE7BDEDREQETbEEKEWEbqCQDPDEENEEEKEEELEEENcDEMDEpBEEVPEWDEETRESDDEODjCZDYRDEZERDREEPDUEDtBSETDEEODDETDNDTEEEMEEE7BEDDODEEPDEXODEDLEEDREUDERyBENWDEEYMEEEUDODZTEvBERWDQEEEMEEEPEEUDRDDkCELDEEUSEWETUEDELnCEEPEDENEUDEDNXEEZODEDSDrBUEEDNEDDSEPDDELEEENDDEWSEoBDEQDEDTaDODDDMEEEQTEDmCDPDEEWSTYDEDODDELEDDhCEDOEEVDNEEDTSESEEEU",""],["OLFCEEBDDKEEDORFGDBDCSEDLEVFFUADDEBTQdEREEEGFCEEAEBpBQFIDGLDDEMDQFFGGMEERPFGEAFNEEENTFEEDBFHEDXDDEMDEDUDDTMFBEDCFPDETEDNHDBDQCEFNDEZEOWSFGEFLEDEOEDEKFBDDEAGIEEEUEWETDEWIFKEBOEEUELFDDEBDDJDEDYDGFHEADDJEEDQEEEEFJBDCNFEENWDDEAENDLNEDUDYDEQNFKEBSDERPFCEEBGRXMFBKGRENEEEGFICFWENEOFHDBGKEERbEENEEEREEGFBEDCBElBEEDNKBSBDEENDEEVQDESEDEGFDEDFRDUEEJFCEFGRUDERDWEUEEIFEGFMDDYEEHFBEECGMDZDJFBEDDGQDOEDEIFKDCNEDDXPBEEBRDLTETEDLgBLFKFAODEUDNFJCBFKETDDDKFGDCCELEEDLEEDIFHDAEBXRDEDHFCEEBGUNEDETDREEESEJFGDBCDQXEDPGDBDRCEEBNDEDNEEWEVEIFFDCCDPEEQEEKFBDEDGIDEDQaEEUZDKFJBCDSbE","nHjVjVjVjVjV"],["GEEERYaDEYEOEDDPDEPcfETXEEPYEEENfERDEUDYEOEaDPEDVDDDSEEPDDEaREYXEOEESEUEEXTDDWEEEOEEWSEDcPEEEMEEQDEDWDESDEOEDDMgBUEDESeELEDEREREeEODEDSDEDLDEgBRDDVYEDOEDDRdDRDEOEEDREDEMEEQEEQEEDZPEEYEDXMDYeEEODEYTEDDLEEENEbDDDLEDDPEEEYRDEELEDEYELYEEVDDENEfDQTDbfUEELEEDQDDWDEDYWDaNEWDEPDEDReEDNeDPEEDPDERdEEPEEEKeEDDTEbUQDYEESEcEKEDDQDEYYESDEDPEEESEDMEDRDcSFZDEQEEEQEEPEEUEDMEEeRDEMDeENEETDEDRDZEaPFEcNXEEWDEQDEEVEW",""],["GEEEKDDEVQDESZZOEENEEEODREDRDEQDEZMDDSEDPDESDEOEDNVEDEOWDTZDUEQDEREDRDDODEDLEXREDDUEXLDEDUDMDDQEEELDEELEEEQDOEEDWMDEDPDDPDEDPEEUELDDDNEDELEWYEDPDREEPEWDODEDMDEUEEMEEREQDDDLEDEMEEESELEDEUaSEPEZNEDESEQSEESEELDDENDDDVPEEPDEDLDDEMEEENEDDMYaEREDMVEEPDEDMEEREDNDEDQFEPDEOEENbDVENEDPDEQEcKEEEMEDEMEDEMDEDLZUEDDMEEEQZDMeEMEDDOEPXZEVREEEMEEREDOEcPEPEVESEDSDXWENETEDPEENETEUETEPEDEYOEEOTEDELEDEODEDVMDEDNEEDLEEENDDODUEEDNDEDMDDDMEDELEEEPEEPDDMEEELEDDMDEENZDEVOETEZOEYDEMEEQERUDE",""],["QSrBEPEEVQEDERWUDUEZRSDDRDEELEEEMDDENDDlBEEXTDBJELVUDWWPaSEDEPEELDEDREPsBEEDPEQDePVEENYEENEDURDDEQEPDDVUDDsBSEREEJEDETDUDWaODEEOEPDEREXETQEEsBDQDEMEDDNETESWDEREEOEDESDMEEDPEQYED6BDEDTDSAEAJEBDEDOYETTDDEMEDPEDDOXDEOEDEVgCXEMDEEOXEDWXNEDEMDEDNDaEVREPDEOxBeQADBJEAEDERDDMDDQEYEUEMEDDNWfTENDDsBDREEXLEDQEEEMcELEDQEEEOEELEEDODEObDDODvBYSAEAJEAEEFNEFMDUEERTDEDMDEPDEEUDOEDQFEKDEnBDVDENEVDEODEEMEUVDEDREMEEENDDDNEEPEEUR",""],["HEDEQEERERaDDEXEOEEELDYEEDQDEENWEESEEDxBSDETDENEEXDENeTDEDaELeDQaEUbEEPDEDQYEEEQDDDQDDRDDDTeDNEEEPEEDODDDZPEDTDDEYDWELEDEREEPEEEREDMcEDDMcEEELDEfLgBEOEDWDTDDaUDEENEDEMdEDDLcfeLEYDZFERDDNEDEWEOEWEEEPDEOfDENE1BETDDZMDYEEQDcTDEEWQdEDSDEDNEDEMDEDZELnBLEESbDhBSDDYNEDZEENDDaPEDXDDDLEEWVDDERdEDVPEEDPYEWDDZhBKbEEELEDaWDDOEEREDSEcEOEVDWEDEOEDEPEEQDDZEDNEEDRVEXDEWDEQEDQaDEDQEDXbYTDEZDNDDUEEZVDQEWhB",""],["PEDEqBFFHDBFHSEqBEDYKCFDCICHFBSE0BEDtBFFHDBFGSEsBEDETKCFDCIEIIBTEuBEDEbFFHDBGGTE4BEDOKCFDCIDIJBTE3BEDYFFHCCEGTEhCEDXKCFDCIDJIBTEuBEDzBFFHEBFGTEkBEDLKCFDCIDIIATE8BEDrBFFHDBFGSEuBEnBKCFDCIDIIATEjBEDEqBFFHDBGGTEpBEDEHKCFDCIDIIATE8BEbFFHDBFHSEgCEDlBKCFDCIDIHBTEiBEuBFFHDCEFTEuBEDkBKCFDCIEIJBTEgBEzBFFHDBEGSEqBEeKCFDCIDJIATErBEDEUFFHDBFGTEgCEDEUKCFDCICIHBTEwBEgBFFHDBGHTE5BEDmBKCFDCIDHHBTEiBEjBFFHCCEGSE6BEDZKCFDCIEIIATE",""]],[["1BdDELEDEdhBDfWDEnBNDEDfUEsBELEEbEDdEDEYDERDhBDEREDDTDgBEZEEEddkBDXEEQEEETeDEenBEbEVZDlBEcDUmBDDDUnBDcEZgBEQEDEYbEjBEDYpBTDEhBRDlBEXeEecDEDZEEEPjBEDTEdDEEWEDUEDEdkBSeEqBDDcEWEEOEjBEEdEaDXZEDEREbEDEiBiBWEEENEkBDTEEEWEjBEXDDeDwCDjBEDaDDDTEDESDEZDEdEEEaYEEQEaDEEgBEEMEEEUEaDDDgBDEEPEEEegBDcVDEgBDEPmBfDEYDaXnBDDDUDEEgBODDDZEDDSEDaDEDcE",""],["OZEOEbXeDMeXEDREDcPDaDEMDEfYODWEYWEEDWDNEDREETEEEMEEWDEMEDUEaEQbEEScEYQDESDUEEEaNEEUZDEOEdEYDWPDDDREeDLEWEDYaYEDODTEEDTDdREDOEYEDENDETDVaDVDDDPDDYEEUdOZEEESEEPDSEDEPgBDVEOEUEYEDaPDDDREfVDEKEYEEDNEXDEPagBEOEWEDDOEDDbNEDEMEEaREEDNDEDWDEPEDVEPDDXXDEQEDEVDRDDVDEDTENEEDNEEEOEEDUEPEESDEDRDEDSDDMEDUZZEfREDPEDESDVEDVZDYEZMEYEEEVDQaDEPEEDPEDELEEEODiBMDXDEEQDaERDEDOEEcLEWEEEXEQEPEYEDDOEEELEXEDEU",""],["LDEQqBDcDRcQDEDOXDDPEEEMEEoBDDENEEEKEVDEUEELEEUXDgCEEWRDYEPDDDQEVESDED9BEDNEEEXMDDDSDERETEELEDE7BEEESDDUQEEENDDENEREDEQDEO2BDOEENEDDQZERWEEEPDD-BDDSEDPDDTDUEDEREODXWDErBEEKEaERDENEDELEDDSUDEDgCWDEOEDXQDEDNEDETEZ7BEUYEDaNfDNEToCDTEEDSEOWEEELEEEMEXEENEqBEDYDNDEEQDEOEEODEDOEEDRVEqBEYDXPDUDWDTEEEMEbnBYDEETaWOEEQEEEPEE8BWESEEEQDcQERWEEEOEDmBDDVDELEgBTTDREEDOEDD_BDUEDOEDEMEDDXODEQDa",""],["RIFBEDDAGUREDIFDDDBDCQDDPEEEMKEQBKKEETDEXEVDEEFDEDFOEZOFAEDEAGJDXEEEFFHEAECNYDEIFEGFPEEQEEKFBDEDBFJEDEPDEDODDENbEEEFFEDDAEBRDEbKAEGUGFMDDETZUEDEGFKEBODDSDEMFKBGNDEUDEOEDELEEDQDDKFCDDCBEODEENEPFLAGHEEEPDDDJFDIGTREMFKCDBMEbDDLEECSCCDDDPDThBEQDEGFKBDBQXDEDIFGEBDDLEZMFIDBFLEEPDPFKBEASESREBDDDCGNTEDgBNEEEPDEIFKDCTSYFEBCSFGURETEEDVDEEFEGFMEDEOEDEJFFDDAGLDDEOEDVWDDDTDKFCDDCCDTEaIFDDEBCEKEVFEIFAEDEAGSENEEDGFDEDFQDEPEEELDDEADPCCDGMEEPDEDPaRFCEDBFQEDDKEREBCEFGLETEOFLCEMDEDMEDEHFDEDBESDEQDNFCDECGNEDWDNEVEEESEJFJBFOEEDTDODDETBCEFODENEEEOEbMFGEFOEEEXIFBEDDGHEYEDRaEEZIFJBFMZEDE","nHjVjVjVjVjV"],["GEZEETEEPEDPEDZVDfMDDZEEUDTDEQDEDQaDERDXUEEPdWEEQDdDDQEZVDEDSEDODDYDDUDUEQbEEODEEPEEENcDDQDEDOEXEEDLEEEUDSEEEPDDENEEERDEPYDUEEDUEDLDiBTfDVDVEMEEENdDDTEUDDEOcDEOaEVEEEKEDEXDPDEDNDYDgBODEEOEEEODfDRDEWENEDXEREXDEDOjBOdEELEEbSDEESEREREEUDEDSDDOEEENEDDZQaeSEDaEUSDZEVEEaWQEEUEREkBXQDEDQDWEEMEDXEEUEDREXEREDNfEdTESWDDDSEEUfTDEPDDYEOEDXDSEDENXDEDTDEELEEFNEDESDYDEOEDDMFEEOEDELDaDDDNDEEQcDaESacUEDNDYgB",""],["SMEUDTEETbRDUUSDDbMWEDcMEEUEMEEDLEDENEEVREcNDDDMDEDLEEDNDDDPEUDbNEDNEEEVOEYEMDEPDEPEEETENDDDLEVDEVESSEDUYDKETDUEDTEELEDPEDPEDEMDEEMDDDNEEEODDZKETbEDMEUEQEDDMEERbTYDQDEELESEabODDNDEDRWEWQDDEODENEEEMEENEDELEDREDEWTOEERDEDQDaKEEEMEEDQENDcEMEESSDEELDEDMDDaTXEQEEQDODUEEESEMVDDUEEPEEOWEDRDEQEDTEKXEEEKEDELcDDPfLDDENFEQEELEEETOEEEXTDLDDEOEENEEDNDDDQEOEEEQDDPEEKEEXETEKEEDMEDQDEEKEEEXMDDUDWELEEEOEELDZaDKEEEWMESEEENDEWTEZNDDDLEEEXLDEOEEXSEDQDEMEEDVQQD",""],["GDEEQEEQDEDOEDVDEEQDEWaVDEREEQDDEOWEUDgBEODEELEEEQEEEMEWbESEDEMEDEQEVEEDMDDERcDERDEDSEDLEEENEESEDUEDENDEDNEEDSDEDUQEFEQDUDePEXEDQEEEODZbEDPETEcEODEDQDDTDEDODEDdMcDZbWEDMEEERDDDPEVfEQEQeDDQEeqBEEEVDMgBkCaZZDED_BEEUEEOEDDSEDD-BEZEVDVDDEOEEQEDEODdTDEEQDDRbEDUTaDEXDDOEEEPEEDQDDdODEDSEDNEEEOEEYDZXDLaEEEVDUSEDEOEbWWEEDTDDRDEEOEDEPEENfEPEDUEEVWEUDEEREEOEEDWTDXEEQXEEDNEEEXEMDYEDUEDWDPEEQaDEDSEENEDSEEEQDYDDMEXD",""],["IEEEKfDdMDEDPEDEPDEWDaQEgBELEEREEQcEaEDPDDDLaEEEOYDEEPDVEDfMEEEMEDTEEEQaEEMbDEQEEEODEDOEEXEEOdDEXUDWdESDEKEVgBSgBDYDPEEPdDDPDEZDPEDEQEDEMDEDVEELDEUDDDVUEDVDETEVDEOEDEbQTEEEOEDXEVEDMEEEUDSEYEELcESDEZDELEEEVDVVDWEEERSjBELEWEUfWEDEWOEEENEEEPDVDESDEDRDEDWRDEETTDEYTEDDOEeQEEWDEDPEDVEPDEDPETEDUDjBQEYSDUDgBEQDDERVEEEVOEEENEEENEDWEDOEDEcSDDVTEYhBTDDLbEEEMEEEPEEEKEbDDPEDEOETbEDWWDEEQaDEMDETEEDOEEENDETDEEOEEUEEOEDEOEEE",""],["PEDEoBFFHDBFGTEsBEDiBKCFDCICHGATEpBED1BFFHCCEGTEkBEDEeKCFDCIDIIBTEkBEDEaFFHDBGHSE5BEDWKCFDCIDIIBTEwBEDnBFFHDBFHTEwBEDXKCFDCIDIHBTEwBEDlBFFHDBGHTExBEDUKCFDCIEIIBTExBEDlBFFHDCFGTEyBElBKCFDCIDHHBTEmBEDEuBFFHDBGGTElBEDEOKCFDCIDIHBTE1BEvBFFHDBGHTEqBEDKKCFDCIDHHBTE-BEwBFFHDCFGSErBEDjBKCFDCIDHHBTElBEtBFFHDBFGSEvBENKCFDCIDIIATE9BEDEuBFFHEBFGTElBEDEQKCFDCIDIIATEzBEtBFFHDBFHTEtBEDaKCFDCIDIHBTEtBE1BFFHDBGHTEkBEDYKCFDCIDIIATE",""]],[["TEWZEhBEhBSEEEgCTEDEjBYEDWEmBDTEfEWiBDEDTDEblBSDEDhBDD0BEDDUEEhByCEEWEEERkBDETmBEDDNEDEhBDETEDEUDESEDhBDDSEEUpBEdDEODgBEDZEhBDDXEXkBDEDLEbtBDPEEiBhBEREDgBDDDYEEYDQDlBEDSEnBEWgDkBkBREDVEEUkBEjBEXDEYEDajBERkBgBDDDNEdmBEfEDODDdED7BEDaDEPEEiBEcDEXESoBDaEEDWDEDeODfEeEEUjBDEDYEEcENEEYEEDgBEcWhBEDEPEEEcEbDDWDaDEEeEZEETDXEDEXDEDVtBVEETEEE",""],["NEOEEEOEDbDNEEEOYEEDPDDEaLEEFQDTEDEPEEDXPEEEOEDQDEUDEEbNEDESSEETYEaDEXOEccEMDEDTbTEcDEODDQEUDEUEEQEEENEEERETEESEERdVDDEMDEUDDEOZDEUYDDDNEEERDEZEMYDEETDEMEWEDEaVESEEYXDXPEESEUeDEQWEEXDEVYEPEDEKEEUDEDPEUDEQEEeNEaEEMEDESDEQEEEQEUDDSDEbQDTEEVXEEEWRDXiBSUfWEVEDNDEDTETEEDVESXdWETYEEUESEDESDEWPEDEXRDEEOEWbEXDENDDDShBQEDZDbWDPaZDENEDDTDEEUELEDDVVEUEDDTEENEEEMEDEPEDWDEDLfEDNDXEDETEOEDEaNDEDTDUeDDMEEENED",""],["GDEEPDoBEEESDELEEEQDQEYXDEMfmBEDEWEOETEDNEDEPESEYE-BEDUEDPZEWDPDDDMDEYYoBDDdLEEETENVEDEOEDEVhCTDEVVDEEKEEDPEVDREEE7BEEWEWNEEEOWEDQEEVZmBEUEEFNDEDRREEWENETEED-BEVDDZPDRcEPEEENEEUqBDEWDOEDEMDDDSYZYDDLEEuBEMDEDOEEPEEFLEEPEEELDEXS0BDDNDDDWRDWEENaEEQESDpBEDELEEEODDDMdSEEQEEPEEDPuBVEEEWODEZDLEDENEEENEE9BDDSEDDTESDDNEEQEEVEVD6BEEEOEDPDDDNDEERDEUEMEEDSENEvBWEEOEDELEEERDEMXEEDOlCEDWDRZDDMEERDEEMDDSD",""],["PKFHEAECOEDSDKFDEDBEANZDDREDDAEQBEDDLDEDPEDDRDEDZFFCEDBFREQEEDJFADEDBGKEDETDEFFGDCCEJDEDSELFHDFWQEPFAEDEAGLEDQEEXaDNEPFDHFZPERKCPDBDDELDEDPEDERDTEEJFEDDBDBPWEQFFGGOTEEEVeQDDEEFCEEAEBXNVEBDDDCGKEDSEDKFFDDBFOEEODEDGFDDEAFOEETDDDLBDDDRDBDEDJdDDSDDRDDMFGEAEBMEWEDEIFCEFGHdQFIDAECIEEEVDIFFEBFRDRDEDKFAEEDBFOEREEENEbTEEEEFDEDBEARDENEDRICBTEEDLDEUDDEMEDESEEGFEGFNDZDDEGFLAGVNiBEPDSSFKFYYJFLADDPESEDIFKBDDLEEPEDLFEDDBDBREWSBJQDBLLEDVYEESEDHFDEDAEBSVSFDDDCGMEEaGFBEDDGKDEEOENFCEEAFOEDEPRFLAGJEEERZeOEELFKBEZPDDELEGQDBLNEETUcDEEEFGDBCDOEVEEKFLCEHEZDEEPEDSYEDIFFEBFnBEE","nHjVjVjVjVjV"],["IDEYTEEEUYEMEDVEEPaEEEQcDPEEEUEDUDQWDgBEUWDDNEEDRESDEERDEDNDDEZODERcEEUEPEWDEDRDbEOEEEQDSDEDPEEREDEOEDDTDVYXEEDPDEDWDWDENEEQEXDDEMEDVDbENEDERDEOEEDPDEREZfDOiBELDEcEXYnBEDDWDEODEYDPDESDTEEEOEEQEESDESDEEOEDDSZDEDODDEOEUDEdDMDEUEDEPDEPDETDDQEDTEEEPDDEPbEENEEEVDVEDOEDEKEVEESDEDTDYEDPEEYODDEXDEOEDEOEEcPEEaOEEQEUEDDVbTEDYSEDDRjBPEDDMEDDQEWEDDREWEEPEESXEDDNEEDpBDEDQDDUEENEDDQEEQEfDPEDEVEPZEEZQhBDQEQaDEDQYEDDPEEWXcDESEDKEDYYDED",""],["GDEETPEDELEDELEDcQERYEPEEOEENDEDREETDKEEEQUDDQDWDEMEDPDEYDOTDcEPDEUNEDDMEDEMEDELEEELDXEELEEEMERDZDELaEODEUDDODDDMDEREEQEETELEEPEDDNDEDQDEMEDQgBLEEEMDXSEDbNZREEELEEEMDDDMEEELEEEKEEDUDMDDRERDEaMaEEREVPEVEDREDREMEEVDQDQEEELEEERVDENDENEEESEMDEDLEDDTSDEDNDSDDDUREDXDOEVTEYPEDELDDDYXOVDDYEKDEELXETEEDQEDLEEEKZDEREERDREOEDEYLEDEMDEELEEQDEDPDDQEDTTDDPEEMDDZETQDDDLEDELEDEQEOEEELEEELEEEWNEEREPEDDLDDEUSEENDDDMDcPWDEXREERXVEEOEDNVEETZQEEEOEDTTUESEEESEKEEEQDDMEDELDDDOEEDNDDEQY",""],["JEDDSUDEDOEEREEEUSDaEEPiBQEDENEEEZNEeRDEEMhBEPgBDMEEERVEVEEDUEQDDEOEDWEENEEDTDDEPDEZUEDMEEEODEDPEEELDEDTEDiCEEDVFSVDEEQ4BXEVWepBEEEQDEDKEeDgCEDREDEQZDEeNEiBZPEXSEDEPDEENZDbETETDESdEEOEEDTEDOEEOEXDDWXEEENDEELEZVbEEDMEDWEDEOaEENEDENDEDREDETDENEEELEDUZZEDZDOEEENEEEREQDEDTXEDWEETXEPDEZSEFENEEUEEWDNEYaEDSVEDcDRDDEPESEETbEDNDEEQEEVERDUDEERDYUEESEEDaMEDERDEENEEEMXEFaDNDbVDEENEiBLEdVDUEDDNEVEXEEESEETDQDDE",""],["PQEEUEDOiBDRDEDSDELEDeOmBMDEEOEXDYDXDETSdVbEDEMEXEEELDEUEEEPDTEDENEESEEETVDEELDaEDOEEEOEUEDETDRaEWDEREEEMDEDPEEVEDEOEESETEEEQDEUEREDDNDEETDDQETEEESTDEEREREXEXWEEEMEDaESaEDXQEEDQDVEEERDDTDERDEREQEETEDVVEEDNEEEOEEEMEEEODXEEEVDPEEESDDOEaENEWaDDSEDEPDEDRDEEYWcOEcSEDPEDESDdTEDWcOEEEWDMEVEEREiBMeEESEDMEEUDUEETEDUVEDfUEUDOEXEEXWDRDEdEVPEEEMfDEMdEENeETbUEDEPDDDPEDdEKEbTEETEEELhBREVEXDDEOEDDSEXDUEEPXEDETWE",""],["PEDEqBFFHDBFGTEqBEDbKCFDCICHGATEwBEDiBFFHEBFHTE0BEDEPKCFDCIDIHBTE0BEDEtBFFHDBFHSEnBEDXKCFDCIDHIBTEwBEDkBFFHDBFGSE1BEDMKCFDCIDIIBTE6BEDoBFFHDBFHSEwBEDZKCFDCIDIIATEuBEDrBFFHDBFGSEuBEdKCFDCICIHATEvBEDEgBFFHEBFGTEzBEDENKCFDCIDIIATE2BEuBFFHDBEGSEvBEDXKCFDCIDHIATExBEeFFHEBFHTE7BEDmBKCFDCIEIIBTEfEmBFFHDBGHTEzBEmBKCFDCIDIIBTEjBEDEfFFHEAGHTEzBEDEkBKCFDCIDHIATEgBEpBFFHDBFGTEyBEDUKCFDCICIHBTE0BEgBFFHDBEGTE8BEDJKCFDCIEIIBTE",""]],[["QEkBWDEEKDDgBDEDRDEDVEcmBDEbETEjBEhBDUEgBEUEDmBbSDbDEEcEWEeEDUDEDkCUDEDiBLoBEdEXDEXEDDYDhBEDUgDgBEDdDYDDWEEEbEMDEDiBEREEEYFEEMDEDYlBbclBEEDYD8BEcEQEEWDEDcEDTDDEbEDEUEEEMeEEEUqBDEXEjBQEDfEhBZEYEpBSFhBEDUEDdDRoBEDREEDaEDEODD4BEEEVjBDDEaEVEEEbbEcfEEYmBD-BLEEEUEhBdDEEXEEbYDcEDEgBEWEEVpBESDESEDDXEEmBNEjBEaEXEDXEuBQDnBDTEETDjBDDEQEEUE",""],["KEDTDDQEEEXPEDDUETDEXEQEEQDENDEDQEdEWDXOEEEQdDUYDDVEDQEDPEDETcSDEDSDDETVbSEgBEMEVEEEPEDbOZEEDYRDESEDEREODETDEEPXEEEPXDEDPDEDbQEEDMEDEOEEDXEYQEVEEPDaDDQEEEMEDSEDePEYESETDEDTTEDEQEEDSEENEEELEEDREDDQDEELEETEEREDEVQEDEcMEDETEEKEEVEDOEEREdWeDMEDDSZEEEREDPDEEKEEEQEWESadDDUDDPDZDREERDEWXYEEELEDDSEDEPDEOEDXEDTDcUDEVPDEDReEDOYdEDODEDRDEDMEcVXDEVEENDDSEEEQDDSDDEQEEEMEVDEaEMDDETEETEENETEiBYPDhBQEEWDMEDUEDERDEDMEEENaEVEEENEDbQE",""],["IeqBTEEENdYDPDDVDPDEDgCUDEEMEDEMEDENEEQDUcqCEKEEEXVsBEWTEiCEELZDESZDRYEEREE7BEEYEPDDOEDDNEEELEEXEPDE8BEEEQTDEQbEFQDPETEEEMEDpBDEEQDQEDENDERWEEEQERrCENEYDDQEERDEKEEESEODWDEqBDDTSEEDUPEUEERVEEEMEtBEUEENbERDDDQEEPEQEEREEpBEDPEDTEUeQTEEDPDYElBEEDSUWEEEKETEDDXPDaEmBDWYDDDRcNEEENDEETD6BEDDVENEDSEDDQEQDERDEDPaDqBEPDEUEEPEDUDQaZXEnBEDSDENXEgBUELEESDE-BEUDEOEcYOgBERE",""],["HDELFDIGPDVEEFFGEADCBMEVEEELICCQCBDDEKEXDEEMDDDUOFCEEFVDVMFEHGNdEGFCJGQDTOFCEDBDCQDRERFHDBGMbDQEEfQNFJBFODEWEEKKCSFGQDDWQDDEYEFFKCDSEDMDEDKFGEBCEPEXELEEWUEPFGEAEBOEEQDEDJFCDECCERRSFBEECGLEDDTMFEGFNEDEPEDDMCEDBDMFAEEDKEEEPEEEPEDOEEEGFKCDBUDSDEIFFECCEODSDDEHFEHGJEDETNFHDBEAZVLFGEBCEIEDTEERDEETEPEDEHFHDBENEEQEUHDBDOCCEFMEDDNEVEDEPEEEFFEECCDNEEETDKFAEDEAGHEEUEEDREDVWNFKFBSDOEENFCEEBDDKDVDDEIFEEDGiBEEEGFCIFNDEXDPBEEBDRADIKEEEPEEELDcEEEFKBDBODEUEMFCEDCGKEDRDEDIFFGGKYEEEGFBEEBCDWcHFBDEDGIEZESEDEPDEPEPFCEEAEBNEEEQDDEKHDAEMELLDDDSDXDDDTEHFDDEADCPEDENDELFBEDDBFJEUEDENEDDSEdIFFEBCDBQeE","nHjVjVjVjVjV"],["OfOeDODEDWDaQcDDYTEZQEbDDUEDOYEDESEXREEENZEDXDDEKEXYEEVDDDLEcEDODESYEEEWREDEMEEEZNDETDcVXEEDMaEEEMaDEDRgBEQDENEDESEDEQDEMZEDEQDDEVREaESEEEaSDDVDODEEQDhBREEQEbXEQEEVDDMfDTaDShBENEbDPEDYEESEPDDEPEDWDENDDTEXEETDDDNeEDRXEEDNEEQDEEQEDEMEEETEDQEELEEENEjBODESEVEDRDETEDESDEMEDEUEOEEEODEUDEEMEEEQDSEEDUEPEcEEOcEETENDESEUEDEVEENEEEXOEEESDTEDWSEDZWEYTEDSYEEEPDEELEYDERjBPEEQEEUDEDSUDEEVENEDENZFEENEEERDDcNDDWDEDQEQDVEDE",""],["KDQEEODEDPEDVUEQEREDVZSREERDDPEDEVObWQEEELEEEKEEFOEESELEDQEDbKEEPEEELDWEDPDERDELEEEXODSDDDQEETDNDENEEQESDDESVDEKEEXELEEEUNEEETDRQDEDNXEYDNEEODEYELDEDMYEZELEEQVESDYEEPEOEEDLEEEPEDLDDDWETDMEESDELEDELEEEKYEEVDMEEENUWEEELEEEPWDEMXEDELEDENEDSDbNDENDDRDEXQERXDEUEDNDDPDEXDPEEMERDYEOEEEOEELEDEXLEEELEDWDNEEDQEDOEDQEDOEEVDQRDTETEDEMDDVREEESEODRcDENEREDDREPYEEMDEDRDODEEUUQEEEXPDENDDDSRDEDUTDQESDDbLDDESEREELDEDNDSEEDLEEEVNEDEMDEEQENDEDSRDETDENWEDDNEDEQEZOEENEZLEE",""],["HEEbUUXEEEVREEDUEaOEEEPEeVSEZEESDENEWEXDDWFSEVDTDEDREEQEDQEDEQjBODEETDEPEERDEEYTERYDEQEbEFREDOEDEODEEUSEVEDEQDEDQEEPDERDUEDETEUDEDObDEPDEDSETEDTEEVREfEUETDDODEEUVDDQEDEQEEOEDEOEWlBMEbDSDDEQDDEOEDDQDEESDEWTEEOEERDXEaDDNEEEWQDEEREEOEEELZEEUDEDQDEDMDESDDEQEDEOEEENEUEEEOEEEQDEVDETDRXEXEDOEgBEODEDODEDXDMEEEOXEEVcEOfEDPEEENEDEXSDDEMZETEDXDEUSEDZEDPDSDdYDEUDEMD4BRDEQEEeOErBEEETcSEEkCDEPEDUDEDWEODErBDEEWDTEENEEDVERE",""],["JEDPEDEOdEDPEDEMeEDSDEQDTaEEEREEWaVEEKDEbERDDSDDDVENEEEMDEDQEZEEREETEDOESEDWEEODDEPEEEMEEZEVTETfEETDEQEDMDDVDDSDYEEEREDRDEMEEDUUEEEUREaDDOjBDPEDETDPEEEZNEEDSEQDEDSDEDRDDXSDETeUjBMEDXETWkBERDDREEPaEESDDTEDNDbEENcDEDPDaDEKbETEDEQEDQEEbELEEbELEDEZELeXEDEODEEKEEESUEEDbMDEXEERDDQEDTEEOZfTDbEEPEEWETUYEEXDTDEXEUVEEQZXhBVEENEEEQEEEPDDDQDEXDPgBELEDDREYEDODEDOEEDSDEDQXEDDOEVEEELDDEQEEEUESDEDMDEDYDLdDDELEDSEDDSddDSDELD",""],["PEDEqBFFHDBEGSEsBEDYKCFDCICGGBSE0BEDmBFFHCCEGSE0BEDEcKCFDCIDHHBTEoBEDEbFFHDBFGSE6BEDUKCFDCIDIIATEzBEDfFFHDCEGTE5BEDfKCFDCIDHHBTEpBEDpBFFHDBGGTEuBEDfKCFDCIDIJATEnBEDtBFFHDBGGTEqBEpBKCFDCIDHHATEjBEDErBFFHCCEGTEqBEDEjBKCFDCICIHATEiBEnBFFHDBGGTEzBEDLKCFDCIDHIATE9BEkBFFHDBFHSE3BEDXKCFDCIEIIATEvBEpBFFHDBEGTEzBEeKCFDCIDHIATEtBEDEpBFFHCCEGSEtBEDENKCFDCIEIJBTEzBEZFFHDBFHTEhCEDjBKCFDCIDJIBTEiBEcFFHDBGGTE-BEDUKCFDCIEIIBTE",""]],[["JEEEXEkBENEZEbEEEcEDDXDgBXEEbDhBSDEfEEeEeETEEEQEZEEeEDUEEEQjBElBESnBDWEfgBDeDWEDaFcDEQEDEhBREEEXDXEDbDaEEEcEbD9BEEVEDEYEDUEmBWFYDEDTDEiBEPlBDEaDDEREEDVaEgBEcEEEUEEXEEESdDEDVEEDjBWEETDDbDEEVDVEDEfEZnCDLDEdEEEUEEEiBSElBEUcEmBDYEEUgBDEDWDEXEEWEEDSDEDWZiBEDbFEEbETEDEYDEDQEEEREEDbETEfEDDTDDeEYEmBDNEDmBDEZSEEET_BqCXdEEgBEkBPDEYDDrBPhBEDEeWDVE",""],["HbYXabDVEEEMEEENEDTWEEUEDDNEbEERDUEEVUDEDREDQDEDOcEEQDDDUESEWEVDDWEOEZDEMZZDDEQEXDDaOEZEYDQEXDEDXEVDSEVTEccRDEEPDhBUDXEODEEKEaEERcdNEWFEENEDEUEXENEbDEREOEEENEEEOEDESEENEDDREDDQVEWEdSYEWETDEZTEEDREDUEEMDDUXEEYEENDEDMDEUEDTDEDSEQaDEDSEETEDVEOWDESEXDERYEDVEEEMZEZEELEESEDERERDDWEDENEEDTSEDEXDpBDDDTfREEWEODEDQDEUETDETDXDYDEWOEDfOEDDTDEPEEDZLEEEVEPEEEVELEDDZTDEVXDEREUDDaDMEDESESEDEREZEUDEOEEESDDZQ",""],["OD7BEDDNDEDQESDDEYSDVENEEETpBEUEVDDUZDQWDaD_BDTaDDMEEEODWUEcDMEEqBUEEDQEQEEELDDEQXEEPED9BEERDTDDERDEPDEaQEPEYDvBUWWEEWDOERDDEWENvBDEOEDEVEMDEPEEEMDZDREUDqBEDEODEENDEDUEUDPUEDDNDEDODwBEDODTDETEQDESEVUEEEODDqBUEEEMWDEDQDDXENDEPEEE8BEWEDREDLDWEDELEEQFEVkCDEQSDEDPDEDSDEUOEDEQED-BEUEEPESEDDZNEXbD7BDEQEDEMEEQEEDNDEREVDDNEDDQEtBVDEDRDSDESDDMEEEWREjCTEDEMEEEQYDEWQDEDSDSqBDDEPEEWQDETDESSEEERE",""],["KPFFECCETWDEEFGDBDCSVEDPDEDUFGNDDDODDTEEDMEDMFBEEBDCrBEEGFGEBDDJcEDIFDIGVODOFCEEAEBPDEDVEHFADIGJEEFLbEDZEMEOFGEAEBMEEDTTCDEBPEBDEESVEEOaEDDGFCDDCFMeELFIDADDKEDWEEKEDbDQQFEDDFYaHFADEDBGHEDDTEDJFJCBFTEOEEHFGDBFODEEUEMKADRDEEMDDEWREEEQEEGFHDBEMEEEWLFBDEDAGKEETDMFBEGGNYPFCDDCFOEDREDDJFBDDEGNXEDEPDDEOYEDEFFCDFFTDREEEKGEQDBDEESERDREbEDGFKFAVEVEHFIDBFKdEDMDEWYDEIFEDDFUREEDJFBDHGKEDEMEDMFCDECCEMDUDEDHFGDBFMDESEEEMEDDBTBKNDDVDWDEQELFKDCMEVDREBLGJEEELEEMFIDGJEDYDJFJBFWQEELFBEDDBFODDPEETDEYDNDDLFEDDBDBMDEDQETDEDBQDALPTEERbEDEGFKFAYNEDEJFDDEBGIEDEVDEOEEcQNFKCDANEEEPD","nHjVjVjVjVjV"],["GEEEZSbENeVEDWDENEEeUTDEbEVEMEDDYDQDESEEWDNEEEWQDEUDEDpBDEENDDEPETEEETEEUTDEDTDEWPEEENEEEUfQEPEEZEScDDNfEDVEODUEDePiBPWEEDdKEEZaUDVEEEjBDaEENEEgBLDEDOEDEQDEDNjBEREVEUDEDLEDVcEEMDUEDETEEMDEDYDPEEESDTEDXQEEYaDEOWhBUZDEDSDESEESZEWUfbSESEZETWDDETfEQDDNEEENDETDDEZEjBEDDZDYREdNDEDUEEMEDZDELDXDEUdEXUEYdVEEPDSEDVeeMDEDQEDESEENEDYEDSEOEDEYEMmBNEVEDUEEPDDDSEaSFENEcETEEPEDcMEYEEETDD",""],["GDEDQDDRESEEKEDENEEQDEPEEQEEOEEPVXEEREOEEWERcWNEESYQWEEDMEDELEEEMDYDPEEPESEbPXUDDEMfDLEEEQRDZEPEDSEPEDUbPEDNEbDODESENDEEQEDQEDLEDDQDQDfRFLEDEMDEDTPEEEMEVDQDDDNaDTDETRDEDODEDKEDUEELEEDLDUESEDEXMEVEETELEDDMEEPDZDZNEDNEEREENDXEUESDETODVDEEVQEDWRXREDDMDEQEEnBEEMWEFENEUDDRETEVELDEDMEDEMEeKEDEQXEEKEEEPWDDNDEDUESDPEELEEEQEPDEREVVEELEEDOEEWQEEMDEDREQEDNEDENWEEODEDTELeOEEEQDPEEDTELDEXEMEDUEODEENESDEOEEOEDETENEENDDYODERDDELDcEPEDKEEEODDNhBMEDDOEZOEE",""],["MDEQEEREETDDODXEXEEODfOEEENEfEVEQDDUZDQEeREaDERETEDZTDDEQDEQEEEKDDXDDDWDNYEaEEVEOEDDRWEDEPbESEDDREXEEOEdENEEVYbDENEEPDDEREDETVEWEbELDDYDbDODEENnBNEZEDXTDYSDDVeDDYMEDES1BEDUVEEOEETDEqBgBELEXEEE-BEEREESYqCEXEaETEEVSDEDVDUYEWcUEEPXbDEDNDDESEEQEDEREUDEPDDYTEEWEXEUEENEEDODbaDTYVEEVDDEMDDDXDEOaXDEDNEEEODEDXYEMEDYEEMEDEREYVDEDPDVEFENEEEXNEEQEDEWDEVYDSdELEDYEESaDDNZDaEPEDYUDE",""],["JESEDERDWDEEVOcESDEDTXDEQDDEPiBEMfEETSYEDVfDPDEDNgBEDTYEVEELDEDOEEXDQZEEEPEUZdEESDRDEaSEDEUbELEDDREEPEEaWDDPDDENEEDQEDTEEQETaYEhBREEYRDEDTEOEcEODDEVEENfDENETEEEWRDETDVEEEPEDODWEDTDDDSEDENEEDOEgBNEDDVUEDVEVESEDENEDREEENEDEdSEPEDEOEEDODEDNdDUEEETDELDaDDEKcZZEEEKDXEEEPEDREEELEEXbEOEEEPEEXSDESEcTfENEEEOEEEREESEDMEDRaiBESEPDEETEPEXDEVEWEPEDEQEEPEDETDDSWEDDPEEXEEPEEWUEVDEDKEEEOEEETEQEEEREELZeUEEERXDDDSDEEKEWDER",""],["PEDEtBFFHDBFGSEoBEDbKCFDCIDGHATEvBED0BFFHEAGHTEiBEDEkBKCFDCIDJIATEeEDEjBFFHDBGGTEwBEDoBKCFDCIDJIBTEdEDVFFHDCFGTEiCEDUKCFDCIDIIBTEyBEDbFFHDBFGTE9BEDoBKCFDCIDHIATEgBEDvBFFHDBEGSErBEcKCFDCIDHIBTEuBEDElBFFHCCEGTEwBEDEVKCFDCIDIHATEvBE3BFFHEAGHTEiBEDgBKCFDCIEIIBTElBEuBFFHDBGGTEsBEDOKCFDCIEIIBTE3BEnBFFHDBFFSE2BEbKCFDCICIHBTEwBEDEgBFFHDBFGSE1BEDEaKCFDCIDIIATEpBEjBFFHDBFGSE5BEDjBKCFDCIDHIATElBEdFFHDCFGSE-BEDoBKCFDCIEIIBTE",""]]];
/* Shared by the Web menu and the signed Apps Script race handler. */
var CrateMap=(function(){
  'use strict';
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', cache=[];
  const feather=900;
  function spots(lap,stage,isFeather){
    const pattern=Math.min(lap,CrateLayoutData.length)-1,key=(pattern*9+stage)*2+Number(isFeather);
    if(cache[key])return cache[key];
    const distances=[];let d=0,n=0,shift=0;
    for(const c of CrateLayoutData[pattern][stage][Number(isFeather)]){
      const v=alphabet.indexOf(c);n+=(v&31)*2**shift;
      if(v<32){d+=n;distances.push(d);n=shift=0;}else shift+=5;
    }
    return cache[key]=distances;
  }
  function marked(masks,lap,slot){
    return !!(parseInt((masks[lap-1]||'')[slot>>2]||'0',16)&(1<<(slot%4)));
  }
  function take(masks,lap,slot){
    if(marked(masks,lap,slot))return 0;
    let mask=(masks[lap-1]||'').padEnd((slot>>2)+1,'0'),i=slot>>2;
    masks[lap-1]=mask.slice(0,i)+(parseInt(mask[i],16)|(1<<(slot%4))).toString(16)+mask.slice(i+1);
    return 1;
  }
  function location(lap,slot){
    if(!Number.isSafeInteger(slot)||slot<0||slot>=9000)return null;
    const stage=Math.floor(slot/1000),index=slot%1000,f=index>=feather;
    const d=spots(lap,stage,f)[f?index-feather:index];
    return d===undefined?null:stage*4000+d;
  }
  function collect(masks,lap,slot){
    if(location(lap,slot)===null)return {fruit:0,feathers:0};
    const stage=Math.floor(slot/1000),index=slot%1000;
    if(index>=feather)return {fruit:0,feathers:take(masks,lap,slot)};
    const target=spots(lap,stage,false).length;
    let fruit=0;
    for(let source=1;source<=lap;source++){
      const n=spots(source,stage,false).length;
      const end=Math.ceil((index+1)*n/target);
      for(let j=Math.ceil(index*n/target);j<end;j++)fruit+=take(masks,source,stage*1000+j);
    }
    return {fruit,feathers:0};
  }
  function remaining(masks,lap){
    let fruit=0,carry=0,feathers=0;
    for(let stage=0;stage<9;stage++){
      for(let source=1;source<=lap;source++){
        const count=spots(source,stage,false).length;
        for(let i=0;i<count;i++)if(!marked(masks,source,stage*1000+i)){
          fruit++;if(source<lap)carry++;
        }
      }
      for(let i=0;i<spots(lap,stage,true).length;i++)if(!marked(masks,lap,stage*1000+feather+i))feathers++;
    }
    return {fruit,carry,feathers};
  }
  return {spots,location,collect,remaining};
})();
