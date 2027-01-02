import 'server-only';
import { tx } from '@/lib/db';
import { apply } from '@/lib/store/coins';
import { record as audit } from '@/lib/store/audit';

/**
 * Coins handed out from Kick chat with `!add @name 500` and `!marbles @name`.
 *
 * Who may do it is decided before this is called (see `lib/add-command.ts` and `lib/marbles-command.ts`);
 * this only pays. The coins go through the ledger like every other movement,
 * so the member sees "Gift from sunnyrocks in Kick chat" in their history,
 * and each grant lands in the audit log under the giver's name.
 */

export type ChatGrantOutcome =
  | { ok: true; detail: string }
  | { ok: false; reason: 'not-linked' | 'already-paid' };

const REF_TYPE = 'kick-chat-add';

export async function grantFromChat(input: {
  giverUsername: string;
  targetUsername: string;
  amount: number;
  command: '!add' | '!marbles';
  /** Kick's message id: a retried delivery must not pay twice. */
  messageId: string;
}): Promise<ChatGrantOutcome> {
  const result = await tx(async (client) => {
    // Coins belong to site accounts, so the name has to be a linked one.
    // Ties (an old link still carrying a name somebody else now uses) go to
    // the most recent verification, which is the account that holds it today.
    const { rows: found } = await client.query<{ user_id: string; kick_username: string }>(
      `SELECT user_id::text, kick_username
         FROM kick_links
        WHERE lower(kick_username) = lower($1)
        ORDER BY verified_at DESC
        LIMIT 1`,
      [input.targetUsername],
    );
    const target = found[0];
    if (!target) return { ok: false as const, reason: 'not-linked' as const };

    if (input.messageId) {
      const { rows: paid } = await client.query(
        'SELECT 1 FROM coin_ledger WHERE ref_type = $1 AND ref_id = $2 LIMIT 1',
        [REF_TYPE, input.messageId],
      );
      if (paid.length > 0) return { ok: false as const, reason: 'already-paid' as const };
    }

    const userId = Number(target.user_id);
    const after = await apply(client, {
      userId,
      delta: input.amount,
      kind: 'giveaway',
      reason:
        input.command === '!marbles'
          ? 'Marbles win in Kick chat'
          : `Gift from ${input.giverUsername} in Kick chat`,
      refType: REF_TYPE,
      refId: input.messageId || null,
    });

    return {
      ok: true as const,
      userId,
      kickUsername: target.kick_username,
      balanceAfter: after.balance,
    };
  });

  if (!result.ok) return result;

  await audit({
    actor: `${input.giverUsername} (Kick chat)`,
    action: 'balance.granted',
    target: String(result.userId),
    detail: {
      delta: input.amount,
      via: input.command,
      kickUsername: result.kickUsername,
      messageId: input.messageId || null,
      after: result.balanceAfter,
    },
  });

  return {
    ok: true,
    detail: `gave ${input.amount} MC to ${result.kickUsername} (balance now ${result.balanceAfter})`,
  };
}
