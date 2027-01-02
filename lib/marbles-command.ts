/**
 * `!marbles @kickusername` — pays a marbles winner from Kick chat.
 *
 * Parsing, the allow-list and the wording only, so it can be checked without a
 * database or a webhook. The list is in code for the same reason as the one in
 * `add-command.ts`: whoever is on it can mint coins.
 */
export const MARBLES_COMMAND_USERS: readonly string[] = ['mattyspinss', 'sunnyrocks'];

export const MARBLES_PRIZE = 500;

export function canUseMarblesCommand(senderUsername: string): boolean {
  return MARBLES_COMMAND_USERS.includes(senderUsername.trim().toLowerCase());
}

/** The winner's Kick name, or null when the message is not a clean command. */
export function parseMarblesCommand(content: string): string | null {
  return /^!marbles\s+@?([A-Za-z0-9_-]{1,40})\s*$/i.exec(content.trim())?.[1] ?? null;
}

/**
 * Sent when the winner has no linked account. Kick caps a message at 500
 * characters, and this must never contain something shaped like a real
 * verification code, because the site reads its own messages too.
 */
export function marblesSignUpReply(username: string): string {
  return (
    `@${username} you won ${MARBLES_PRIZE} MattyCoins, but your Kick account is not linked to the site yet! ` +
    '1) Go to https://mattyspins.com and sign in with Discord. ' +
    '2) Open your profile and get your Kick code. ' +
    '3) Type that code here in chat. ' +
    'Then give us a shout and we will add your coins.'
  );
}
