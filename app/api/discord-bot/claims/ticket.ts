import type { PoolClient } from 'pg';
import { lookup } from './lookup';

// Read only. Website orders and milestone claims remain the fulfillment records.
export async function ticket(db:PoolClient, discordId:string, kind:string){
  const {rows:people}=await db.query(`
    SELECT u.id,k.kick_user_id,r.username FROM users u
    JOIN kick_links k ON k.user_id=u.id AND k.verified_at IS NOT NULL
    JOIN razed_links r ON r.user_id=u.id AND r.status='approved'
    WHERE u.status='active' AND u.discord_id=$1
    AND NOT EXISTS (SELECT 1 FROM razed_links other WHERE other.user_id<>u.id
      AND other.status='approved' AND lower(other.username)=lower(r.username))`,[discordId]);
  if(people.length!==1||!people[0].kick_user_id)return {hold:'identity'};
  const person=people[0];
  const {rows:[w]}=await db.query(lookup,[discordId,person.kick_user_id,person.id]);
  const base={discordId,kind,month:w.month,usd:w.usd,username:person.username};
  if(kind==='lossback'){
    const {rows:[prior]}=await db.query(`
      WITH recent AS (SELECT id FROM razed_snapshots WHERE period='badge:last-month'
        AND fetched_at BETWEEN greatest(timezone('UTC',date_trunc('month',timezone('UTC',now()))),now()-interval '15 minutes') AND now()
        ORDER BY fetched_at DESC,id DESC LIMIT 1)
      SELECT CASE WHEN count(*)=1 THEN min(wagered)::text END AS usd
      FROM razed_wagers JOIN recent ON recent.id=snapshot_id WHERE lower(username)=lower($1)`,[person.username]);
    return {...base,prior:prior.usd,manual:true};
  }
  if(w.usd==null)return {hold:'wager'};
  if(kind==='store'){
    if(w.suggested_coins!==500)return {hold:'minimum'};
    const {rows}=await db.query(`SELECT id::text AS id,item_name AS label,status
      FROM redemptions WHERE user_id=$1 AND status IN ('pending','approved') ORDER BY created_at LIMIT 30`,[person.id]);
    return {...base,items:rows};
  }
  const {rows}=await db.query(`SELECT c.id::text AS id,coalesce(t.name,'Tier')||' ($'||t.threshold::text||')' AS label,
      c.status,c.reward::text AS reward
    FROM milestone_claims c JOIN milestone_tiers t ON t.id=c.tier_id
    WHERE c.user_id=$1 AND c.cycle=$2 AND c.status='pending' AND t.active AND t.threshold>0
      AND t.threshold<=$3::numeric AND NOT EXISTS (SELECT 1 FROM milestone_lifetime_members WHERE user_id=$1)
    ORDER BY t.threshold LIMIT 30`,[person.id,w.month,w.usd]);
  return {...base,items:rows};
}
