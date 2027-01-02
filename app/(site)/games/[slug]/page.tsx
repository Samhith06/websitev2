import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { gameConfigs } from '@/lib/mock';
import { disabledGames, gamesAreKilled, limitsFor } from '@/lib/store/settings';
import { currentUser } from '@/lib/player';
import { gamesAvailable, settingsFor } from '@/lib/store/profile';
import { LIMITS } from '@/lib/games';
import type { GameSlug } from '@/lib/types';
import { GamesGate } from '@/components/games/GamesGate';
import { Blackjack } from '@/components/games/Blackjack';
import { Baccarat } from '@/components/games/Baccarat';
import { ChickenRun } from '@/components/games/ChickenRun';
import { Dice } from '@/components/games/Dice';
import { Keno } from '@/components/games/Keno';
import { Limbo } from '@/components/games/Limbo';
import { Mines } from '@/components/games/Mines';
import { Wheel } from '@/components/games/Wheel';

/** One component per game. */
const GAMES: Record<
  GameSlug,
  (props: { limits: { minBet: number; maxBet: number }; soundOn: boolean }) => React.ReactNode
> = {
  mines: Mines,
  chicken: ChickenRun,
  dice: Dice,
  limbo: Limbo,
  wheel: Wheel,
  keno: Keno,
  blackjack: Blackjack,
  baccarat: Baccarat,
};

const isGame = (slug: string): slug is GameSlug => Object.hasOwn(GAMES, slug);

export function generateStaticParams() {
  return Object.keys(GAMES).map((slug) => ({ slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const game = gameConfigs.find((g) => g.slug === slug);
  return {
    title: game ? game.name : 'Games',
    description: game?.description,
    robots: { index: false, follow: false },
  };
}

export const dynamic = 'force-dynamic';

export default async function GamePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!isGame(slug)) notFound();

  const user = await currentUser();
  if (!user) return <GamesGate reason="signed-out" />;

  // Hiding the screen is a courtesy; every play endpoint refuses server-side
  // too, which is the part that actually enforces this.
  const [settings, killed, disabled] = await Promise.all([
    settingsFor(user.id),
    gamesAreKilled(),
    disabledGames(),
  ]);

  const config = gameConfigs.find((g) => g.slug === slug);
  // The rail is told the same figures the server will check the round against,
  // so a player is stopped at the input rather than by a refusal after staking.
  const limits = await limitsFor(slug, {
    minBet: config?.minBet ?? LIMITS.minBet,
    maxBet: config?.maxBet ?? LIMITS.maxBet,
  });

  if (!gamesAvailable(settings)) {
    return (
      <GamesGate
        reason={settings.excludedUntil ? 'excluded' : 'opt-in'}
        excludedUntil={settings.excludedUntil}
      />
    );
  }

  const game = gameConfigs.find((g) => g.slug === slug)!;

  if (killed || !game.enabled || disabled.includes(game.slug)) {
    return (
      <div className="gate">
        <h1>{game.name} is off right now</h1>
        <p>
          This game is temporarily disabled. Your balance is untouched and any round already in
          progress has settled normally.
        </p>
        <Link className="btn" href="/games">
          Back to games
        </Link>
      </div>
    );
  }

  const Game = GAMES[slug];
  return (
    <div className="g-page">
      <header className="g-head">
        <div>
          <Link href="/games">All games</Link>
          <h1>{game.name}</h1>
        </div>
      </header>
      <Game limits={limits} soundOn={settings.gameSound} />
    </div>
  );
}
