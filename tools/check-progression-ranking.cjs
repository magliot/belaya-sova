const assert=require('node:assert/strict');
const {createRanking}=require('../server/preview/ranking.cjs');
let now=Date.UTC(2026,10,30,4);
const db=createRanking(':memory:',()=>now);
const A='0'.repeat(32),B='1'.repeat(32);
const run={action:'submit',season:db.handle({action:'leaderboard'}).season,scoring:3,tester:A,runId:'attempt.0001',mode:'normal',seed:1911,hero:'bear',dur:42,
  dist:414,coins:37,trainingFruit:37,courseFruit:0,crevasseCoins:0,feathers:0,gates:2,rings:0,rules:1,score:566};
function start(b){return {...b,ticket:db.handle({...b,action:'begin'}).ticket};}
try{
  const first=start(run);now+=43000;
  assert.throws(()=>db.handle({...first,score:575}));
  assert.throws(()=>db.handle({...first,dist:50000,score:50152}));
  assert.throws(()=>db.handle({...first,courseFruit:37,trainingFruit:0}));
  assert.equal(db.handle(first).best,566);
  assert.equal(db.handle(first).totalScore,566);
  const second=start({...run,tester:B,runId:'attempt.0002',dist:614,score:766});now+=43000;
  assert.equal(db.handle(second).rank,1);
  const third=start({...run,runId:'attempt.0003',dist:114,score:266});now+=43000;
  assert.equal(db.handle(third).rank,1);
  const result=db.handle({action:'leaderboard',tester:A,period:'week'});
  assert.deepEqual(result.rows.map(row=>[row.rank,row.score]),[[1,766],[2,566]]);
  assert.equal(result.me.rank,2);assert.equal(db.handle({action:'leaderboard'}).me,null);
  const long=start({...run,runId:'attempt.0004',dist:200414,score:200566,courseFruit:20,trainingFruit:17,dur:9130});now+=9131000;
  assert.equal(db.handle(long).giftFruit,37);assert.equal(db.handle(long).collected,111);
  console.log('PASS seasonal cumulative score, weekly best, physical fruit, two players, training zero, signed start and retry');
}finally{db.close();}
