import { timingSafeEqual } from 'node:crypto';
import type { PoolClient } from 'pg';
import { tx } from '@/lib/db';
import { ownerIds } from '@/lib/admin';
import { apply } from '@/lib/store/coins';
import { owner, enabled, allowed } from '@/lib/discord-claims';
import { ticket } from './ticket';
import { lookup } from './lookup';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const snow = (s: unknown) => typeof s === 'string' && /^[1-9]\d{16,19}$/.test(s);
const send = (status:number, data:object={}) =>
  Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
type Claim = {
  id:string; user_id:string; discord_id:string; kick_id:string; kick_name:string;
  sent_at:Date; stream_id:string; channel_id:string|null; post_id:string|null;
  status:string; coins:number|null; ledger_id:string|null; draw_ref:string|null;
};
function authorized(req:Request, key?:string) {
  if (!key || !/^[a-f0-9]{64}$/.test(key)) return false;
  const actual=Buffer.from(req.headers.get('authorization')||''), expected=Buffer.from('Bearer '+key);
  return actual.length===expected.length && timingSafeEqual(actual,expected);
}
function summary(c:Claim){
  return {id:c.id,streamId:c.stream_id,discordId:c.discord_id,kickUsername:c.kick_name,
    sentAt:c.sent_at,channelId:c.channel_id,status:c.status,coins:c.coins,receipt:c.ledger_id,draw:c.draw_ref};
}
async function tier(db:PoolClient,c:Claim){
  const {rows:[t]}=await db.query(lookup,[c.discord_id,c.kick_id,c.user_id]);
  if(!t || t.month!==c.sent_at.toISOString().slice(0,7))return null;
  // Giveaway only. Inactive viewers can be absent from a populated monthly board.
  if(t.identity_ok && t.board_ok && t.fresh && t.absent_from_populated_board)
    return {month:t.month,usd:'0',suggestion:250};
  if(![250,500].includes(t.suggested_coins))return null;
  return {month:t.month,usd:t.usd,suggestion:t.suggested_coins};
}
async function pending(db:PoolClient){
  const audience=process.env.DISCORD_CLAIMS_AUDIENCE || '';
  const {rows}=await db.query<Claim>(`
    WITH batch AS (
      SELECT d.id FROM discord_giveaway_claims d
      JOIN users u ON u.id=d.user_id AND u.discord_id=d.discord_id AND u.status='active'
      JOIN kick_links k ON k.user_id=u.id AND k.kick_user_id=d.kick_id AND k.verified_at IS NOT NULL
      WHERE d.post_id IS NULL AND d.status='pending' AND d.next_attempt<=now()
        AND ($1::boolean OR d.discord_id=ANY($2::text[]))
      ORDER BY d.next_attempt,d.received_at LIMIT 10 FOR UPDATE OF d SKIP LOCKED
    )
    UPDATE discord_giveaway_claims d SET next_attempt=now()+interval '60 seconds'
    FROM batch WHERE d.id=batch.id RETURNING d.*`,
    [audience==='all',audience.split(',').map(x=>x.trim())]);
  const claims=[];
  for(const c of rows.sort((a,b)=>a.sent_at.getTime()-b.sent_at.getTime())){
    const {rows:[prior]}=await db.query(`SELECT channel_id FROM discord_giveaway_claims
      WHERE discord_id=$1 AND stream_id=$2 AND channel_id IS NOT NULL LIMIT 1`,[c.discord_id,c.stream_id]);
    claims.push({...summary(c),channelId:prior?.channel_id??null,tier:await tier(db,c)});
  }
  return send(200,{claims});
}

class Refusal extends Error {}
export async function POST(req:Request){
  if(!enabled())return send(404);
  const queueKey=process.env.DISCORD_CLAIMS_KEY;
  const approvalKey=process.env.DISCORD_APPROVAL_KEY;
  const read=authorized(req,queueKey);
  const decide=approvalKey!==queueKey && authorized(req,approvalKey);
  if(!read&&!decide)return send(403);
  if(Number(req.headers.get('content-length'))>2048)return send(413);
  const q=await req.json().catch(()=>null);
  if(q?.action==='status'){
    const check=await tx(async db=>db.query("SELECT 1 FROM discord_giveaway_claims LIMIT 0"));
    return send(200,{ready:check.rows.length===0,role:read?'queue':'approval',owner:ownerIds().includes(owner),
      public:process.env.DISCORD_CLAIMS_AUDIENCE==='all',payments:process.env.DISCORD_CLAIM_PAYMENTS==='true'});
  }
  if(q?.action==='ticket'){
    if(!read)return send(403);
    if(q.kind==='status')return send(200,{tickets:1});
    if(!snow(q.discordId)||!allowed(q.discordId)||!['store','milestone','lossback'].includes(q.kind))return send(400);
    return tx(async db=>send(200,await ticket(db,q.discordId,q.kind)));
  }
  if(!q||!['pending','bind','review','pay','reject','close'].includes(q.action))return send(400);
  const worker=['pending','bind'].includes(q.action);
  if(worker?!read:(!decide||q.actor!==owner||!ownerIds().includes(owner)))return send(403);
  if(q.action!=='pending'&&(!snow(q.channelId)||!snow(q.messageId)||typeof q.id!=='string'||!/^[a-f0-9]{40}$/.test(q.id)))return send(400);
  try{
    return await tx(async db=>{
      if(q.action==='pending')return pending(db);
      const {rows:[c]}=await db.query<Claim>('SELECT * FROM discord_giveaway_claims WHERE id=$1 FOR UPDATE',[q.id]);
      if(!c||!allowed(c.discord_id))return send(404);
      if(q.action==='bind'){
        if(c.post_id)return send(c.post_id===q.messageId&&c.channel_id===q.channelId?200:409);
        await db.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[c.user_id]);
        const conflict=await db.query(`SELECT 1 FROM discord_giveaway_claims WHERE channel_id IS NOT NULL AND
          ((discord_id=$1 AND stream_id=$2) <> (channel_id=$3)) LIMIT 1`,[c.discord_id,c.stream_id,q.channelId]);
        if(conflict.rows.length)return send(409);
        await db.query('UPDATE discord_giveaway_claims SET channel_id=$2,post_id=$3 WHERE id=$1',[c.id,q.channelId,q.messageId]);
        return send(200);
      }
      if(c.post_id!==q.messageId||c.channel_id!==q.channelId||c.discord_id!==q.discordId||c.stream_id!==q.streamId)return send(403);
      if(q.action==='close'){
        const open=await db.query(`SELECT 1 FROM discord_giveaway_claims WHERE discord_id=$1 AND stream_id=$2 AND status='pending' LIMIT 1`,[c.discord_id,c.stream_id]);
        return send(open.rows.length?409:200);
      }
      if(c.status!=='pending')return send(200,summary(c));
      if(q.action==='reject'){
        await db.query("UPDATE discord_giveaway_claims SET status='rejected',decided_by=$2,decided_at=now() WHERE id=$1",[c.id,owner]);
        return send(200,{...summary(c),status:'rejected'});
      }
      const {rows:links}=await db.query(`SELECT u.id FROM users u
        JOIN kick_links k ON k.user_id=u.id JOIN razed_links r ON r.user_id=u.id
        WHERE u.id=$1 AND u.discord_id=$2 AND u.status='active' AND k.kick_user_id=$3
        AND k.verified_at IS NOT NULL AND r.status='approved' FOR UPDATE OF u,k,r`,
        [c.user_id,c.discord_id,c.kick_id]);
      const t=links.length===1?await tier(db,c):null;
      if(q.action==='review')return send(200,{...summary(c),tier:t,payments:process.env.DISCORD_CLAIM_PAYMENTS==='true'});
      if(process.env.DISCORD_CLAIM_PAYMENTS!=='true')return send(403);
      if(!t||q.month!==t.month||q.suggestion!==t.suggestion)return send(409,{error:'refresh'});
      if(typeof q.draw!=='string'||!/^[a-zA-Z0-9_-]{1,40}$/.test(q.draw)||
         !Number.isSafeInteger(q.coins)||q.coins<1||q.coins>2147483647||!Number.isSafeInteger(Number(c.user_id)))return send(400);
      const draw=q.draw.toLowerCase();
      const prior=await db.query("SELECT 1 FROM discord_giveaway_claims WHERE kick_id=$1 AND stream_id=$2 AND draw_ref=$3 AND status='paid'",[c.kick_id,c.stream_id,draw]);
      if(prior.rows.length)return send(409,{error:'duplicate'});
      await apply(db,{userId:Number(c.user_id),kind:'giveaway',delta:q.coins,
        reason:'Kick giveaway '+draw+' / stream '+c.stream_id,refType:'discord_giveaway',refId:c.id});
      const {rows:receipts}=await db.query(`SELECT id FROM coin_ledger WHERE user_id=$1 AND ref_type='discord_giveaway'
        AND ref_id=$2 AND kind='giveaway' AND delta=$3`,[c.user_id,c.id,q.coins]);
      if(receipts.length!==1)throw new Refusal();
      const {rows:[paid]}=await db.query<Claim>(`UPDATE discord_giveaway_claims SET status='paid',
        draw_ref=$2,coins=$3,decided_by=$4,decided_at=now(),ledger_id=$5,suggested_coins=$6 WHERE id=$1 RETURNING *`,
        [c.id,draw,q.coins,owner,receipts[0].id,t.suggestion]);
      return send(200,summary(paid));
    });
  }catch(err){
    if((err as {code?:string})?.code==='23505')return send(409);
    return send(503);
  }
}
