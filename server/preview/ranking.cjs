// Independent acceptance leaderboard. Only anonymous test aliases are public.
const http=require('node:http');
const {createHash,createHmac,randomBytes}=require('node:crypto');
const vm=require('node:vm');
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs');
const path=require('node:path');

function createRanking(filename,clock=Date.now){
  if(filename!==':memory:')fs.mkdirSync(path.dirname(filename),{recursive:true});
  const db=new DatabaseSync(filename);
  db.exec(`PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS players(id INTEGER PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE);
    CREATE TABLE IF NOT EXISTS season_settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS season_rides(
      season TEXT NOT NULL, player INTEGER NOT NULL, run_id TEXT NOT NULL, score INTEGER NOT NULL, dist INTEGER NOT NULL,
      hero TEXT NOT NULL, date INTEGER NOT NULL, finish INTEGER NOT NULL, collected INTEGER NOT NULL, gift INTEGER NOT NULL,
      PRIMARY KEY(season,player,run_id));`);
  db.prepare("INSERT OR IGNORE INTO season_settings VALUES('preview_key',?)").run(randomBytes(32).toString('hex'));
  const secret=db.prepare("SELECT value FROM season_settings WHERE key='preview_key'").get().value;
  // Exercise the same scoring and ticket rules as the release, with a dedicated test identity and secret.
  const rules=vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../apps-script/Code.gs'),'utf8')+
    '\n;({season:SEASON,goal:GIFT_GOAL,beginRide,validateResultFields,checkedStart,creditedFruit})',{
    Date:class extends Date{static now(){return clock();}},
    PropertiesService:{getScriptProperties:()=>({getProperties:()=>({BOT_TOKEN:secret})})},
    Utilities:{computeHmacSha256Signature:(message,key)=>Array.from(createHmac('sha256',key).update(message).digest())}
  });
  const find=db.prepare('SELECT id FROM players WHERE token_hash=?');
  const register=db.prepare('INSERT OR IGNORE INTO players(token_hash) VALUES (?)');
  const insert=db.prepare('INSERT INTO season_rides VALUES(?,?,?,?,?,?,?,?,?,?)');
  const ranks=db.prepare(`WITH attempts AS (
      SELECT *, ROW_NUMBER() OVER(PARTITION BY player ORDER BY score DESC,date,run_id) AS attempt
      FROM season_rides WHERE season=? AND date>=?
    ), sums AS (SELECT player,SUM(score) AS totalScore,SUM(collected) AS collected,SUM(gift) AS giftFruit
      FROM season_rides WHERE season=? GROUP BY player),
    board AS (SELECT a.player,a.score AS best,CASE WHEN ?=0 THEN s.totalScore ELSE a.score END AS score,
      a.dist,a.hero,s.totalScore,s.collected,s.giftFruit FROM attempts a JOIN sums s ON s.player=a.player WHERE attempt=1)
    SELECT *, RANK() OVER(ORDER BY score DESC) AS rank FROM board ORDER BY rank,player`);
  function board(since,player){
    const all=ranks.all(rules.season,since,rules.season,since),own=all.find(row=>row.player===player);
    const me=own?{rank:own.rank,score:own.score,best:own.best,totalScore:own.totalScore,collected:own.collected,
      giftFruit:own.giftFruit,giftGoal:rules.goal,giftReady:own.giftFruit>=rules.goal}:null;
    return {season:rules.season,giftGoal:rules.goal,rows:all.slice(0,30).map(({player,...row})=>({...row,name:'Тестировщик '+player})),me};
  }
  return {close:()=>db.close(),handle(body){
    if(!body||!['leaderboard','begin','submit','feathers'].includes(body.action))throw Error('Действие не поддерживается');
    const key=body.tester||'';
    if(key&&!/^[a-f0-9]{32}$/.test(key))throw Error('Некорректный тестовый профиль');
    const hash=createHash('sha256').update(key).digest('hex');
    const now=clock(),shift=3*3600000,moscow=new Date(now+shift);
    const monday=Date.UTC(moscow.getUTCFullYear(),moscow.getUTCMonth(),moscow.getUTCDate()-(moscow.getUTCDay()+6)%7)-shift;
    if(body.action==='leaderboard')return {ok:true,...board(body.period==='week'?monday:0,find.get(hash)?.id)};
    if(!key)throw Error('Требуется тестовый профиль');
    if(body.action==='begin')return rules.beginRide({id:hash},body);
    rules.validateResultFields(body);
    const start=rules.checkedStart({id:hash},body),end=start+Math.round(body.dur*1000);
    if(body.action==='feathers')return {ok:true};
    // No transaction crosses an event-loop turn. Retries use the same primary key.
    db.exec('BEGIN IMMEDIATE');
    try{
      register.run(hash);const id=find.get(hash).id;
      const duplicate=db.prepare('SELECT 1 FROM season_rides WHERE season=? AND player=? AND run_id=?').get(rules.season,id,body.runId);
      if(!duplicate){
        const last=db.prepare('SELECT MAX(finish) AS finish FROM season_rides WHERE season=? AND player=?').get(rules.season,id);
        if(start>now||end>now+12000||start<(last.finish||0))throw Error('Время заезда не подтверждено');
        insert.run(rules.season,id,body.runId,body.score,body.dist,body.hero,now,Math.min(end,now),body.courseFruit+body.trainingFruit,rules.creditedFruit(body));
      }
      const all=board(0,id).me,week=board(monday,id).me;
      db.exec('COMMIT');return {ok:true,...all,weekRank:week.rank,weekBest:week.score};
    }catch(error){db.exec('ROLLBACK');throw error;}
  }};
}
if(require.main===module){
  const filename=process.argv[2],port=Number(process.argv[3]||18643);
  if(!filename)throw Error('Usage: node server/preview/ranking.cjs <test-db-file> [port]');
  const ranking=createRanking(path.resolve(filename));
  const server=http.createServer(async(req,res)=>{
    const reply=(status,body)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':'*'});res.end(JSON.stringify(body));};
    const url=new URL(req.url,'http://localhost');
    if(url.pathname!=='/rank')return reply(404,{ok:false});
    try{
      if(req.method==='GET')return reply(200,ranking.handle({action:'leaderboard',period:url.searchParams.get('period')}));
      if(req.method!=='POST')return reply(405,{ok:false});
      const chunks=[];let size=0;
      for await(const chunk of req){size+=chunk.length;if(size>4096)return reply(413,{ok:false});chunks.push(chunk);}
      reply(200,ranking.handle(JSON.parse(Buffer.concat(chunks).toString('utf8'))));
    }catch{reply(400,{ok:false,permanent:true,error:'Некорректный тестовый результат'});}
  });
  server.requestTimeout=10000;
  server.listen(port,'127.0.0.1',()=>console.log('Preview ranking listening on '+port));
}
module.exports={createRanking};
