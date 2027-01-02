import { rows } from '@/lib/db';
import { allGameLimits, disabledGames, gamesAreKilled } from '@/lib/store/settings';
import { LIMITS } from '@/lib/games';
import { gameConfigs } from '@/lib/mock';
import { coins } from '@/lib/format';
import { MARBLES_COMMAND_USERS, MARBLES_PRIZE } from '@/lib/marbles-command';
import { botRedirectUrl, connectedBot, kickAppConfigured } from '@/lib/store/kick-bot';
import { KickChat } from '@/components/admin/KickChat';
import { GameSwitch, KillSwitch } from '@/components/admin/GameSwitches';
import { staffRole } from '@/lib/admin-gate';

export const metadata = { title: 'Games and settings' };
export const dynamic = 'force-dynamic';

/**
 * The operational switches.
 *
 * Everything here is read on every request rather than cached — a kill switch
 * you reach for in an emergency must not wait out a cache. Changing a rate
 * affects future awards only; nothing already in the ledger moves, because the
 * ledger is append-only and rewriting it would destroy the one record that can
 * answer "where did my coins go".
 */
const KICK_RESULT: Record<string, { text: string; colour: string }> = {
  connected: { text: 'Kick account connected.', colour: 'var(--green)' },
  cancelled: { text: 'Kick was not connected: the request was cancelled or expired.', colour: 'var(--warn)' },
  failed: {
    text: 'Kick refused the connection. Check the redirect address and permissions below.',
    colour: 'var(--red)',
  },
};

export default async function AdminSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ kick?: string }>;
}) {
  // The layout's sign-in screen hides this page but would not stop its data being sent.
  if ((await staffRole()) !== 'owner') return null;
  const live = gameConfigs.filter((g) => !g.comingSoon);
  const defaultsFor = (slug: string) => {
    const config = gameConfigs.find((g) => g.slug === slug);
    return { minBet: config?.minBet ?? LIMITS.minBet, maxBet: config?.maxBet ?? LIMITS.maxBet };
  };

  const kickResult = KICK_RESULT[(await searchParams).kick ?? ''];
  const [killed, disabled, limits, stored, bot] = await Promise.all([
    gamesAreKilled(),
    disabledGames(),
    allGameLimits(defaultsFor, live.map((g) => g.slug)),
    rows<{ key: string; value: unknown }>('SELECT key, value FROM settings ORDER BY key'),
    connectedBot(),
  ]);

  return (
    <>
      <div className="sec-head">
        <div>
          <span className="eyebrow">Owner only</span>
          <h1>Games and settings</h1>
          <div className="sh-sub">
            Changing these affects future awards only — nothing already in the ledger moves.
          </div>
        </div>
      </div>

      {killed ? (
        <div className="card" style={{ marginBottom: 14, borderColor: 'rgba(255,92,122,.4)' }}>
          <div className="small" style={{ color: 'var(--red)' }}>
            <b>Every game is stopped.</b> The lobby explains why to players and both play endpoints
            are refusing bets with a 503. Nothing has been staked and no balance has moved.
          </div>
        </div>
      ) : null}

      <div className="card">
        <h2 style={{ fontSize: 15, marginBottom: 4 }}>Games</h2>
        <p className="small muted" style={{ marginBottom: 14 }}>
          The kill switch is checked inside the play route, not just the lobby — a switch that
          leaves the API accepting bets is not a switch. It takes effect on the next request:
          nothing is cached and no deploy is needed.
        </p>

        <div className="linkrow" style={{ borderTop: 0 }}>
          <span className="lk">Every game</span>
          <KillSwitch killed={killed} />
        </div>

        {live.map((game) => (
          <GameSwitch
            key={game.slug}
            slug={game.slug}
            name={game.name}
            disabled={disabled.includes(game.slug)}
            killed={killed}
            limits={limits[game.slug]}
            defaults={defaultsFor(game.slug)}
          />
        ))}

        <p className="small muted" style={{ marginTop: 12 }}>
          Stopping a game refuses new rounds at the door. A hand already in progress settles
          normally — voiding something a player has already staked into would be the worse of the
          two failures.
        </p>
      </div>

      <div className="card" id="kick" style={{ marginTop: 14 }}>
        <h2 style={{ fontSize: 15, marginBottom: 4 }}>Kick chat</h2>
        <p className="small muted" style={{ marginBottom: 14 }}>
          When {MARBLES_COMMAND_USERS.join(' or ')} types <b>!marbles @username</b>, that person gets{' '}
          {coins(MARBLES_PRIZE)} MC. If they have no account here, the connected Kick account tells
          them in chat how to sign up. Any Kick account will do, including a separate bot account.
        </p>
        {kickResult ? (
          <p role="status" style={{ color: kickResult.colour, marginBottom: 10 }}>{kickResult.text}</p>
        ) : null}
        <KickChat account={bot} ready={kickAppConfigured()} />
        {bot ? null : (
          <p className="small muted" style={{ marginTop: 10 }}>
            Before connecting, open the app on Kick&rsquo;s developer page, allow it to write to
            chat (chat:write) and read the user (user:read), and add this redirect address:{' '}
            <b style={{ overflowWrap: 'anywhere' }}>{botRedirectUrl()}</b>
          </p>
        )}
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <h2 style={{ fontSize: 15, marginBottom: 4 }}>Limits</h2>
        <p className="small muted" style={{ marginBottom: 14 }}>
          The defaults every game falls back to when it has no limits of its own, and the win cap,
          which is not per-game: it is the backstop that stops a mistake in a paytable minting a
          million coins before anyone notices.
        </p>
        <div className="linkrow" style={{ borderTop: 0 }}>
          <span>Default minimum bet</span>
          <span className="lv">{coins(LIMITS.minBet)}</span>
        </div>
        <div className="linkrow">
          <span>Default maximum bet</span>
          <span className="lv">{coins(LIMITS.maxBet)}</span>
        </div>
        <div className="linkrow">
          <span>Maximum win per round</span>
          <span className="lv">{coins(LIMITS.maxWinPerRound)}</span>
        </div>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <h2 style={{ fontSize: 15, marginBottom: 4 }}>Stored settings</h2>
        <p className="small muted" style={{ marginBottom: 14 }}>
          Every row the site reads at runtime. Anything absent falls back to the value in code.
        </p>
        {stored.length === 0 ? (
          <div className="small muted">Nothing stored — every switch is at its default.</div>
        ) : (
          <div className="tw" style={{ border: 0 }}>
            <table style={{ minWidth: 380 }}>
              <tbody>
                {stored.map((row) => (
                  <tr key={row.key}>
                    <td className="n">{row.key}</td>
                    <td className="n" style={{ textAlign: 'right', color: 'var(--muted)' }}>
                      {JSON.stringify(row.value)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <p className="small muted" style={{ marginTop: 14, maxWidth: '72ch' }}>
        The earn rates — one coin per 180-second block, ×2 for subs, ×2.5 for VIPs (never both), a
        +10 bonus every unbroken hour and a 500-coin cap per stream — live with the points engine.
        Moving them to editable rows is the next piece of work on this screen.
      </p>
    </>
  );
}
