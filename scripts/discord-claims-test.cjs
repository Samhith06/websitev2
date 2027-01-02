'use strict';
const fs=require('fs'),assert=require('node:assert/strict'),ts=require('typescript');
const {PGlite}=require(process.env.PGLITE_TEST_MODULE||'@electric-sql/pglite');
const owner='1435983820968169482', reader='a'.repeat(64),key='b'.repeat(64);
const env={OWNER_DISCORD_IDS:owner,DISCORD_CLAIMS_KEY:reader,DISCORD_APPROVAL_KEY:key,DISCORD_CLAIMS_AUDIENCE:'all'};
const db=new PGlite();
const query=async(sql,args)=> (await db.query(sql,args)).rows;
const deps={'server-only':{},'node:crypto':require('node:crypto'),'@/lib/db':{
 one:async(sql,args)=>(await query(sql,args))[0]||null,tx:fn=>db.transaction(fn)}};
let live=true;
function load(p){
 const js=ts.transpileModule(fs.readFileSync(p+'.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const out={};
 const kick=async()=>Response.json({slug:'mattyspinss',user_id:87944781,chatroom:{id:86456563},livestream:live?{id:77,created_at:new Date(Date.now()-60000)}:null});
 new Function('exports','require','process','fetch',js)(out,n=>{assert.ok(deps[n],n);return deps[n]}, {env},kick);
 return out;
}
async function run(){
 await db.exec("SET TIME ZONE 'UTC'");
 const init=fs.readFileSync('db/migrations/001_init.sql','utf8');
 for(const name of ['users','kick_links','coin_ledger','coin_balances']){
   const part=init.split('CREATE TABLE IF NOT EXISTS '+name+' (')[1].split(');')[0];
   await db.exec('CREATE TABLE '+name+' ('+part+');');
 }
 await db.exec(fs.readFileSync('db/migrations/035_discord_giveaway_claims.sql','utf8'));
 await db.exec(`
 CREATE TABLE razed_links(user_id bigint,username text,status text);
 CREATE TABLE lb_periods(type text,status text,starts_at timestamptz,ends_at timestamptz);
 CREATE TABLE razed_snapshots(id bigint,period text,fetched_at timestamptz);
 CREATE TABLE razed_wagers(snapshot_id bigint,username text,wagered numeric);
 INSERT INTO users(discord_id,discord_username) VALUES ('100000000000000001','demo'),('100000000000000002','demo2');
 INSERT INTO kick_links VALUES(1,'123','demo',now()),(2,'456','demo2',now());
 INSERT INTO razed_links VALUES(1,'Tester','approved'),(2,'Tester2','approved');
 INSERT INTO lb_periods SELECT 'monthly','open',date_trunc('month',now()),date_trunc('month',now())+interval '1 month'-interval '1 second';
 INSERT INTO razed_snapshots SELECT 1,'milestone:'||to_char(now(),'YYYY-MM'),now();
 INSERT INTO razed_wagers VALUES(1,'tester',499.99),(1,'tester2',500);`);
 deps['@/lib/admin']=load('lib/admin');
 deps['@/lib/store/coins']=load('lib/store/coins');
 deps['@/lib/discord-claims']=load('lib/discord-claims');
 deps['./lookup']=load('app/api/discord-bot/claims/lookup');
 deps['./ticket']=load('app/api/discord-bot/claims/ticket');
 const {POST}=load('app/api/discord-bot/claims/route');
 async function post(data,status=200,auth=['pending','bind'].includes(data.action)?reader:key){
  const r=await POST(new Request('https://test.invalid',{method:'POST',headers:{authorization:'Bearer '+auth},body:JSON.stringify(data)}));
  const result=await r.json();assert.equal(r.status,status,data.action+' '+JSON.stringify(result));return result;
 }
 const claim=(id,k=123)=>deps['@/lib/discord-claims'].captureClaim({sender:{user_id:k,username:'viewer',is_anonymous:false},
  broadcaster:{user_id:87944781},content:'!claim',created_at:new Date(Date.now()-500).toISOString(),message_id:id});
 await claim('off');await post({action:'pending'},404);
 env.DISCORD_CLAIMS_ENABLED='true';
 await post({action:'pending'},403,key);
 assert.deepEqual(await post({action:'status'},200,reader),{ready:true,owner:true,role:'queue',public:true,payments:false});
 assert.equal((await post({action:'status'})).role,'approval');
 live=false;await claim('offline');live=true;
 await claim('nobody',999);env.DISCORD_CLAIMS_AUDIENCE='100000000000000001';await claim('restricted',456);
 assert.equal((await post({action:'pending'})).claims.length,0);
 env.DISCORD_CLAIMS_AUDIENCE='all';
 await db.exec(`
 CREATE TABLE redemptions(id bigint,user_id bigint,item_name text,status text,created_at timestamptz);
 CREATE TABLE milestone_claims(id bigint,user_id bigint,tier_id bigint,cycle text,status text,reward numeric);
 CREATE TABLE milestone_tiers(id bigint,name text,threshold numeric,active boolean);
 CREATE TABLE milestone_lifetime_members(user_id bigint);
 INSERT INTO redemptions VALUES(10,2,'Coffee','pending',now()),(11,1,'Private','pending',now()),(12,2,'Done','fulfilled',now());
 INSERT INTO milestone_tiers VALUES(1,'First',500,true),(2,'Next',501,true);
 INSERT INTO milestone_claims SELECT n,2,n,to_char(now(),'YYYY-MM'),'pending',10 FROM generate_series(1,2) n;
 INSERT INTO milestone_claims VALUES(3,2,1,'2000-01','pending',5);`);
 const ticket=(kind,n=2,auth=reader,status=200)=>post({action:'ticket',kind,discordId:'10000000000000000'+n},status,auth);
 await ticket('store',2,key,403);
 assert.equal((await ticket('store',1)).hold,'minimum');
 assert.deepEqual((await ticket('store')).items.map(x=>x.id),['10']);
 assert.deepEqual((await ticket('milestone')).items.map(x=>x.id),['1']);
 assert.equal((await ticket('lossback')).manual,true);
 assert.equal((await ticket('lossback',3)).hold,'identity');
 await db.exec("UPDATE razed_snapshots SET fetched_at=now()-interval '1 hour'");
 assert.equal((await ticket('store')).hold,'wager');
 await db.exec("UPDATE razed_snapshots SET fetched_at=now()");
 console.log('PASS ticket identities, minimum, freshness, order isolation and monthly tiers');
 await claim('one');await claim('one');await claim('spam');await claim('two',456);
 const {claims}=await post({action:'pending'});assert.equal(claims.length,2);
 assert.equal((await post({action:'pending'})).claims.length,0);
 const first=claims.find(c=>c.kickUsername==='viewer'&&c.discordId.endsWith('1'));
 assert.equal(first.tier.suggestion,250);assert.equal(claims.find(c=>c!==first).tier.suggestion,500);
 const q={action:'bind',id:first.id,channelId:'3'.repeat(18),messageId:'4'.repeat(18)};
 await post(q);await post(q);await post({...q,channelId:'5'.repeat(18)},409);
 const pay={...q,discordId:first.discordId,streamId:'77',action:'pay',actor:owner,month:first.tier.month,suggestion:250,coins:321,draw:'Draw-A'};
 await post(pay,403);env.DISCORD_CLAIM_PAYMENTS='true';
 const review=async()=> (await post({...pay,action:'review'})).tier;
 await db.exec("UPDATE razed_wagers SET wagered=0 WHERE username='tester'");
 assert.equal((await review()).suggestion,250);
 await db.exec("UPDATE razed_wagers SET wagered=NULL WHERE username='tester'");
 assert.equal(await review(),null);
 await db.exec("DELETE FROM razed_wagers WHERE username='tester'");
 assert.deepEqual(await review(),{month:pay.month,usd:'0',suggestion:250});
 await db.exec("UPDATE razed_wagers SET snapshot_id=2");
 assert.equal(await review(),null);
 await db.exec("UPDATE razed_wagers SET snapshot_id=1");
 await post(pay,403,reader);await post({...pay,actor:first.discordId},403);
 await post({...pay,messageId:'6'.repeat(18)},403);await post({...pay,coins:0},400);
 await db.exec("UPDATE users SET status='frozen' WHERE id=1");await post(pay,409);
 await db.exec("UPDATE users SET status='active'; UPDATE kick_links SET kick_user_id='998' WHERE user_id=1");await post(pay,409);
 await db.exec("UPDATE kick_links SET kick_user_id='123' WHERE user_id=1; UPDATE razed_snapshots SET fetched_at=now()-interval '16 minutes'");await post(pay,409);
 await db.exec("UPDATE razed_snapshots SET fetched_at=now(); INSERT INTO razed_wagers VALUES(1,'tester',500)");await post(pay,409);
 pay.suggestion=500;
 await db.exec("ALTER TABLE discord_giveaway_claims ADD CONSTRAINT rollback_test CHECK (status <> 'paid')");
 await db.exec("DELETE FROM razed_wagers WHERE username='tester'");
 await post({...pay,suggestion:250,coins:250},503);
 assert.equal((await query('SELECT * FROM coin_ledger')).length,0);
 await db.exec("INSERT INTO razed_wagers VALUES(1,'tester',500)");
 await post(pay,503);assert.equal((await query('SELECT * FROM coin_ledger')).length,0);
 await db.exec("ALTER TABLE discord_giveaway_claims DROP CONSTRAINT rollback_test");
 const [a,b]=await Promise.all([post(pay),post(pay)]);
 assert.equal(a.status,'paid');assert.equal(a.receipt,b.receipt);
 await db.exec("UPDATE discord_giveaway_claims SET received_at=now()-interval '30 seconds'");
 await claim('one');await claim('three');
 const more=(await post({action:'pending'})).claims;
 assert.equal(more.length,1);assert.equal(more[0].channelId,q.channelId);
 const next={...pay,id:more[0].id,messageId:'5'.repeat(18),draw:'draw-a'};
 await post({...next,action:'bind'});await post(next,409);
 await post({...pay,action:'close'},409);
 await post({...next,action:'reject'});assert.equal((await post(next)).status,'rejected');
 await post({...pay,action:'close'});
 assert.equal((await query('SELECT balance FROM coin_balances'))[0].balance,321);
 assert.equal((await query('SELECT * FROM coin_ledger')).length,1);
 console.log('PASS public claims / isolated Postgres: capture gates, 2 viewers, rate limit, queue, binding, tiers, permissions, refresh, rollback, replay, duplicate draw, rejection, archive.');
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>db.close());
