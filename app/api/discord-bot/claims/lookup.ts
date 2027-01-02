export const lookup = `
WITH clock AS (
 SELECT date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS start_utc,
        timezone('UTC',date_trunc('month',timezone('UTC',now())) + interval '1 month') AS next_utc,
        to_char(now() AT TIME ZONE 'UTC','YYYY-MM') AS month
), board AS (
 SELECT b.starts_at, b.ends_at, c.start_utc, c.next_utc
 FROM public.lb_periods b CROSS JOIN clock c
 WHERE b.type='monthly' AND b.status='open' AND b.starts_at<=now() AND b.ends_at>=now()
), player AS (
 SELECT r.username FROM public.users u
 JOIN public.kick_links k ON k.user_id=u.id
 JOIN public.razed_links r ON r.user_id=u.id
 WHERE u.discord_id=$1 AND u.status='active' AND k.kick_user_id=$2
 AND k.verified_at IS NOT NULL AND u.id=$3
 AND r.status='approved'
), snapshot AS (
 SELECT s.id,s.fetched_at FROM public.razed_snapshots s CROSS JOIN clock c
 WHERE s.period='milestone:'||c.month
 ORDER BY s.fetched_at DESC,s.id DESC LIMIT 1
), wager AS (
 SELECT w.wagered FROM public.razed_wagers w
 JOIN snapshot s ON s.id=w.snapshot_id
 JOIN player p ON lower(p.username)=lower(w.username)
), checks AS (
 SELECT NOT EXISTS(SELECT 1 FROM wager) AND EXISTS(
   SELECT 1 FROM public.razed_wagers w JOIN snapshot s ON s.id=w.snapshot_id
   WHERE w.wagered>=0 AND w.wagered::text NOT IN ('NaN','Infinity')
 ) AS absent_from_populated_board,
 (SELECT count(*)=1 FROM player) AS identity_ok,
 (SELECT count(*)=1 AND bool_and(starts_at=start_utc AND
 ends_at >= next_utc - interval '1 second' AND ends_at <= next_utc) FROM board) AS board_ok,
 EXISTS(SELECT 1 FROM snapshot s CROSS JOIN clock c WHERE s.fetched_at BETWEEN
 greatest(c.start_utc,now()-interval '15 minutes') AND now()) AS fresh,
 (SELECT count(*)=1 AND bool_and(wagered IS NOT NULL AND wagered>=0 AND wagered::text NOT IN ('NaN','Infinity')) FROM wager) AS wager_ok
)
SELECT checks.*,clock.month,CASE WHEN identity_ok AND board_ok AND fresh AND wager_ok THEN (SELECT min(wagered)::text FROM wager) END AS usd,
 CASE WHEN identity_ok AND board_ok AND fresh AND wager_ok
 THEN CASE WHEN (SELECT min(wagered) FROM wager)>=500 THEN 500 ELSE 250 END
 ELSE NULL END AS suggested_coins FROM checks CROSS JOIN clock
`;
