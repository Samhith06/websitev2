import Link from 'next/link';
import type { Metadata } from 'next';
import { gameConfigs } from '@/lib/mock';
import { disabledGames, gamesAreKilled } from '@/lib/store/settings';
import { currentUser } from '@/lib/player';
import { gamesAvailable, settingsFor } from '@/lib/store/profile';
import { biggestRoundsToday } from '@/lib/store/play';
import { coins } from '@/lib/format';
import { GAME_NAMES } from '@/lib/games';
import type { GameSlug } from '@/lib/types';
import { GamesGate } from '@/components/games/GamesGate';
import { LOBBY_ART } from '@/components/games/art';

export const metadata: Metadata = {
  title: 'Games',
  description: 'Provably fair games played with the Matty Coins you earned watching.',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

export default async function GamesLobby() {
  const user = await currentUser();

  const [killed, disabled, settings, biggest] = await Promise.all([
    gamesAreKilled(),
    disabledGames(),
    user ? settingsFor(user.id) : Promise.resolve(null),
    biggestRoundsToday(8),
  ]);

  if (!user) return <GamesGate reason="signed-out" />;
  if (!settings || !gamesAvailable(settings)) {
    return (
      <GamesGate
        reason={settings?.excludedUntil ? 'excluded' : 'opt-in'}
        excludedUntil={settings?.excludedUntil ?? null}
      />
    );
  }

  if (killed) {
    return (
      <div className="gate">
        <h1>Games are off right now</h1>
        <p>
          Every game is temporarily disabled while something is checked. Balances are untouched and
          any round already in progress has settled normally. The rest of the site works as usual.
        </p>
      </div>
    );
  }

  const playable = gameConfigs.filter(
    (g) => g.enabled && !g.comingSoon && !disabled.includes(g.slug),
  );

  // Biggest win per game today, so each card carries a real figure rather than
  // a decorative one.
  const topByGame = new Map<string, number>();
  for (const round of biggest) {
    const current = topByGame.get(round.game) ?? 0;
    if (round.payout > current) topByGame.set(round.game, round.payout);
  }

  return (
    <div className="g-page">
      <header className="g-head lobby">
        <div>
          <h1>Games</h1>
          <p>Played with Matty Coins you earned watching. No cash value, 99% RTP before wins
            are rounded down to whole coins.</p>
        </div>
        <Link href="/verify">Verify a round</Link>
      </header>

      <div className="g-lobby">
        {playable.map((game) => {
          const tile = LOBBY_ART[game.slug];
          const top = topByGame.get(game.slug);
          return (
            <Link
              className="g-card"
              href={`/games/${game.slug}`}
              key={game.slug}
              style={{ '--tile': tile.colour, '--plate': tile.plate } as React.CSSProperties}
            >
              <svg viewBox={tile.box} aria-hidden="true">
                {tile.art}
              </svg>
              <span className="g-plate">
                <b>{game.name}</b>
                {top ? <small>Top win today {coins(top)} MC</small> : null}
              </span>
            </Link>
          );
        })}
      </div>

      {biggest.length > 0 ? (
        <section className="g-history">
          <h2>Biggest wins today</h2>
          <div className="g-scroll">
            <table>
              <thead>
                <tr>
                  <th scope="col">Game</th>
                  <th scope="col">Player</th>
                  <th scope="col">Won</th>
                </tr>
              </thead>
              <tbody>
                {biggest.map((round, i) => (
                  <tr key={i}>
                    <th scope="row">{GAME_NAMES[round.game as GameSlug] ?? round.game}</th>
                    <td>{round.masked}</td>
                    <td className="up">{coins(round.payout)} MC</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <p className="g-note">
        Matty Coins cannot be bought. Every result comes from a server seed whose hash you were
        shown beforehand, and you can switch games off again at any time from your profile.
      </p>
    </div>
  );
}
