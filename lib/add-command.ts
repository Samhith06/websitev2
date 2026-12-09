/**
 * `!add @kickusername 500` — a trusted chatter hands out MC from Kick chat.
 *
 * Pure parsing and the allow-list, nothing else, so both can be checked
 * without a database or a webhook. Anything that does not parse cleanly is
 * not a command: a half-typed `!add` pays nobody.
 */

/**
 * Kick usernames allowed to use `!add`, lower-cased.
 *
 * Kept in code rather than an env var on purpose: whoever is on this list can
 * mint coins, so adding somebody should be a reviewed commit, not a setting
 * changed in a dashboard.
 */
export const ADD_COMMAND_USERS: readonly string[] = ['sunnyrocks'];

/**
 * The most one `!add` can give. Not a limit on generosity — a guard against a
 * typo in chat, where an extra zero is one keystroke and cannot be taken back
 * once the coins are spent.
 */
export const MAX_CHAT_ADD = 10_000;

export type AddCommand = { username: string; amount: number };

export function canUseAddCommand(senderUsername: string): boolean {
  return ADD_COMMAND_USERS.includes(senderUsername.trim().toLowerCase());
}

/**
 * `!add @name 500`, `!add name 500`, `!add @name 1,000` — the @ is optional,
 * and nothing may follow the amount, so `!add @name 500 or 5000` is refused
 * rather than read as 500.
 */
export function parseAddCommand(content: string): AddCommand | null {
  const match = /^!add\s+@?([A-Za-z0-9_]{1,40})\s+((?:\d{1,3}(?:,\d{3})+|\d+))\s*$/i.exec(content.trim());
  if (!match) return null;

  const amount = Number(match[2].replace(/,/g, ''));
  if (!Number.isInteger(amount) || amount <= 0 || amount > MAX_CHAT_ADD) return null;

  return { username: match[1], amount };
}
