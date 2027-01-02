/* -------------------------------------------------------------------------- */
/* Slot pictures                                                              */
/* -------------------------------------------------------------------------- */

/*
 * Divine Studios, whose games are only on Stake. The feed had listed just one
 * of the eight, Undead King, which keeps the picture it has. The key is built
 * exactly as `keyFor` builds it in lib/store/slots.ts.
 */
INSERT INTO slots (key, name, provider, image_url, casinos, bonus_buy, source, added_at)
SELECT regexp_replace(lower(name), '[^a-z0-9]', '', 'g') || '|divinestudios', name, 'Divine Studios', image_url, ARRAY['stake'], true, 'manual', added_at
  FROM (VALUES
    ('Undead King', '2026-10-23'::timestamptz, 'https://studio.engine.io/api/asset/image/01a158b6-c47f-7322-b700-3ca6610a64a8'),
    ('Divine Angel', '2026-10-30'::timestamptz, 'https://studio.engine.io/api/asset/image/01a18d63-196a-75ad-8f51-7ed95afab668'),
    ('Lunar Knight', '2026-11-12'::timestamptz, 'https://studio.engine.io/api/asset/image/01a1d251-e5eb-7445-b17b-af59ad593428'),
    ('Wasteland Riot', '2026-11-27'::timestamptz, 'https://studio.engine.io/api/asset/image/01a200c6-223e-73f8-a7a2-092347ae0b30'),
    ('Dragon''s Den', '2026-12-06'::timestamptz, 'https://studio.engine.io/api/asset/image/01a249e7-9403-73a8-8d90-65bec2aa1c03'),
    ('Krampus Curse', '2026-12-14'::timestamptz, 'https://studio.engine.io/api/asset/image/01a27269-bf19-720a-a1bb-739c3838b6d2'),
    ('Cozy Christmas', '2026-12-20'::timestamptz, 'https://studio.engine.io/api/asset/image/01a291d6-4ae7-71b5-a11f-47198d0a9013'),
    ('Forgotten Goddess', '2026-12-29'::timestamptz, 'https://studio.engine.io/api/asset/image/01a2c451-474f-77f7-98c2-c1d876ea1505')
  ) AS divine(name, added_at, image_url)
ON CONFLICT (key) DO UPDATE SET
  image_url = COALESCE(slots.image_url, EXCLUDED.image_url),
  bonus_buy = COALESCE(slots.bonus_buy, EXCLUDED.bonus_buy);

/*
 * Covers for the slots that had none, mostly the classics from migration 017.
 * They are linked from the same image hosts the rest of the catalog uses, and
 * each was looked at against its title. A picture already set is never
 * replaced, so one added by hand on /admin/slots stays.
 */
UPDATE slots SET image_url = art.image_url
  FROM (VALUES
    ('Elvis Frog in Vegas', 'BGaming', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/bgaming/elvis-frog-in-vegas.jpg/cover'),
    ('Bonanza', 'Big Time Gaming', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/big-time-gaming/bonanza.jpg/cover'),
    ('Danger High Voltage', 'Big Time Gaming', 'https://luckmedia.link/btg_danger_high_voltage/thumb_3_4_custom.webp'),
    ('Extra Chilli', 'Big Time Gaming', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/big-time-gaming/extra-chilli.jpg/cover'),
    ('White Rabbit', 'Big Time Gaming', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/big-time-gaming/white-rabbit.jpg/cover'),
    ('Who Wants to Be a Millionaire', 'Big Time Gaming', 'https://duelbitscdn.com/games/evolution/Millionaire.webp'),
    ('Mr Oinksters Key To Riches', 'Booming Games', 'https://cdn.hub88.io/booming/bmg_mroinksterskeytoriches.jpg'),
    ('Crazy Burrows', 'Clutch Gaming', 'https://cdn.hub88.io/clutchgaming/clg_crazyburrows.jpg'),
    ('Cygnus', 'ELK Studios', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/elk-studios/cygnus.jpg/cover'),
    ('Cygnus 2', 'ELK Studios', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/elk-studios/cygnus-2.jpg/cover'),
    ('Katmandu Gold', 'ELK Studios', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/elk-studios/katmandu-gold.jpg/cover'),
    ('Pirots', 'ELK Studios', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/elk-studios/pirots.jpg/cover'),
    ('Pirots 2', 'ELK Studios', 'https://duelbitscdn.com/games/elk/Pirots2.webp'),
    ('Pirots 3', 'ELK Studios', 'https://duelbitscdn.com/games/elk/Pirots3.webp'),
    ('Wild Toro', 'ELK Studios', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/elk-studios/wild-toro.jpg/cover'),
    ('Wild Toro 2', 'ELK Studios', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/elk-studios/wild-toro-ii.jpg/cover'),
    ('Best Xmas', 'Endorphina', 'https://static.raincdn.com/cdn/max-w-640/slots/endorphina-best-xmas.webp'),
    ('Cirque Du Habanero', 'Habanero', 'https://static.raincdn.com/cdn/max-w-640/slots/habanero-cirque-du-habanero.webp'),
    ('Beam Boys', 'Hacksaw Gaming', 'https://duelbitscdn.com/games/hacksaw/BeamBoys.webp'),
    ('Chaos Crew', 'Hacksaw Gaming', 'https://duelbitscdn.com/games/hacksaw/ChaosCrew.webp'),
    ('Chaos Crew II', 'Hacksaw Gaming', 'https://duelbitscdn.com/games/hacksaw/ChaosCrewII96.webp'),
    ('Cubes 2', 'Hacksaw Gaming', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/hacksaw-gaming/cubes-2.jpg/cover'),
    ('Dork Unit', 'Hacksaw Gaming', 'https://duelbitscdn.com/games/hacksaw/DorkUnit.webp'),
    ('Frutz', 'Hacksaw Gaming', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/hacksaw-gaming/frutz.jpg/cover'),
    ('Hand of Anubis', 'Hacksaw Gaming', 'https://cdn.hub88.io/hacksawgaming/hsg_handofanubis.jpg'),
    ('Joker Bombs', 'Hacksaw Gaming', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/hacksaw-gaming/joker-bombs.jpg/cover'),
    ('Keep''em', 'Hacksaw Gaming', 'https://duelbitscdn.com/games/hacksaw/Keepem96.webp'),
    ('Klowns', 'Hacksaw Gaming', 'https://duelbitscdn.com/games/hacksaw/Klowns.webp'),
    ('Le Bandit', 'Hacksaw Gaming', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/hacksaw-gaming/le-bandit.jpg/cover'),
    ('Le King', 'Hacksaw Gaming', 'https://duelbitscdn.com/games/hacksaw/LeKing.webp'),
    ('Le Pharaoh', 'Hacksaw Gaming', 'https://duelbitscdn.com/games/hacksaw/LePharaoh96.webp'),
    ('Miami Multiplier', 'Hacksaw Gaming', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/hacksaw-gaming/miami-multiplier.jpg/cover'),
    ('Pray For Three', 'Hacksaw Gaming', 'https://cdn.hub88.io/hacksawgaming/hsg_prayforthree.jpg'),
    ('RIP City', 'Hacksaw Gaming', 'https://duelbitscdn.com/games/hacksaw/RIPCity.webp'),
    ('Rotten', 'Hacksaw Gaming', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/hacksaw-gaming/rotten.jpg/cover'),
    ('Stack''em', 'Hacksaw Gaming', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/hacksaw-gaming/stackem.jpg/cover'),
    ('Stick''em', 'Hacksaw Gaming', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/hacksaw-gaming/stickem.jpg/cover'),
    ('Twisted Lab', 'Hacksaw Gaming', 'https://duelbitscdn.com/games/hacksaw/TwistedLab96.webp'),
    ('Xpander', 'Hacksaw Gaming', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/hacksaw-gaming/xpander.jpg/cover'),
    ('Blood Suckers', 'NetEnt', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/netent/blood-suckers.jpg/cover'),
    ('Dead or Alive', 'NetEnt', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/netent/dead-or-alive.jpg/cover'),
    ('Divine Fortune', 'NetEnt', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/netent/divine-fortune.jpg/cover'),
    ('Gonzo''s Quest', 'NetEnt', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/netent/gonzos-quest.jpg/cover'),
    ('Mega Fortune', 'NetEnt', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/netent/mega-fortune.jpg/cover'),
    ('Twin Spin', 'NetEnt', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/netent/twin-spin.jpg/cover'),
    ('Beheaded', 'Nolimit City', 'https://duelbitscdn.com/games/nolimit/Beheaded.webp'),
    ('Blood & Shadow', 'Nolimit City', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/nolimit-city/blood-and-shadow.jpg/cover'),
    ('Book of Shadows', 'Nolimit City', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/nolimit-city/book-of-shadows.jpg/cover'),
    ('Bushido Ways xNudge', 'Nolimit City', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/nolimit-city/bushido-ways-xnudge.jpg/cover'),
    ('Deadwood', 'Nolimit City', 'https://duelbitscdn.com/games/nolimit/Deadwood.webp'),
    ('Deadwood R.I.P', 'Nolimit City', 'https://duelbitscdn.com/games/nolimit/DeadwoodRip.webp'),
    ('Disturbed', 'Nolimit City', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/nolimit-city/disturbed.jpg/cover'),
    ('Duck Hunters', 'Nolimit City', 'https://duelbitscdn.com/games/nolimit/DuckHunters.webp'),
    ('Dungeon Quest', 'Nolimit City', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/nolimit-city/dungeon-quest.jpg/cover'),
    ('East Coast vs West Coast', 'Nolimit City', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/nolimit-city/east-coast-vs-west-coast.jpg/cover'),
    ('El Paso Gunfight xNudge', 'Nolimit City', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/nolimit-city/el-paso-gunfight-xnudge.jpg/cover'),
    ('Evil Goblins xBomb', 'Nolimit City', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/nolimit-city/evil-goblins-xbomb.jpg/cover'),
    ('Fire in the Hole 2', 'Nolimit City', 'https://luckmedia.link/nlc_fire_in_the_hole_2/thumb_3_4_custom.webp'),
    ('Folsom Prison', 'Nolimit City', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/nolimit-city/folsom-prison.jpg/cover'),
    ('Karen Maneater', 'Nolimit City', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/nolimit-city/karen-maneater.jpg/cover'),
    ('Mental', 'Nolimit City', 'https://duelbitscdn.com/games/nolimit/Mental.webp'),
    ('Mental 2', 'Nolimit City', 'https://duelbitscdn.com/games/nolimit/Mental2.webp'),
    ('Outsourced', 'Nolimit City', 'https://duelbitscdn.com/games/nolimit/Outsourced.webp'),
    ('Pixies vs Pirates', 'Nolimit City', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/nolimit-city/pixies-vs-pirates.jpg/cover'),
    ('Poison Eve', 'Nolimit City', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/nolimit-city/poison-eve.jpg/cover'),
    ('Punk Toilet', 'Nolimit City', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/nolimit-city/punk-toilet.jpg/cover'),
    ('San Quentin 2: Death Row', 'Nolimit City', 'https://duelbitscdn.com/games/nolimit/SanQuentin2.webp'),
    ('San Quentin xWays', 'Nolimit City', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/nolimit-city/san-quentin-xways.jpg/cover'),
    ('Serial', 'Nolimit City', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/nolimit-city/serial.jpg/cover'),
    ('Stockholm Syndrome', 'Nolimit City', 'https://duelbitscdn.com/games/nolimit/StockholmSyndrome.webp'),
    ('The Crypt', 'Nolimit City', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/nolimit-city/the-crypt.jpg/cover'),
    ('Tombstone', 'Nolimit City', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/nolimit-city/tombstone.jpg/cover'),
    ('Tombstone RIP', 'Nolimit City', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/nolimit-city/tombstone-rip.jpg/cover'),
    ('Tombstone Slaughter', 'Nolimit City', 'https://duelbitscdn.com/games/nolimit/TombstoneSlaughter.webp'),
    ('Warrior Graveyard xNudge', 'Nolimit City', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/nolimit-city/warrior-graveyard-xnudge.jpg/cover'),
    ('Firecracker Frenzy Empress Wealth Buy Bonus', 'Novomatic', 'https://static.raincdn.com/cdn/max-w-640/slots/novomatic-firecracker-frenzy-empress-wealth-buy-bonus.webp'),
    ('Barbarossa: Beyond the Edge', 'Peter & Sons', 'https://duelbitscdn.com/games/peterandsons/BarbarossaBeyondtheEdge.webp'),
    ('Fortune Ox', 'PG Soft', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/pgsoft/fortune-ox.jpg/cover'),
    ('Fortune Rabbit', 'PG Soft', 'https://cdn.hub88.io/pgsoft/pgs_fortunerabbit.png'),
    ('Fortune Tiger', 'PG Soft', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/pgsoft/fortune-tiger.jpg/cover'),
    ('Lucky Neko', 'PG Soft', 'https://cdn.hub88.io/pgsoft/pgs_luckyneko.jpg'),
    ('Mahjong Ways', 'PG Soft', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/pgsoft/mahjong-ways.jpg/cover'),
    ('Mahjong Ways 2', 'PG Soft', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/pgsoft/mahjong-ways-2.jpg/cover'),
    ('Book of Dead', 'Play''n Go', 'https://cdn.hub88.io/playngo/png_bookofdead.jpg'),
    ('Gemix', 'Play''n Go', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/play-n-go/gemix.jpg/cover'),
    ('Legacy of Dead', 'Play''n Go', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/play-n-go/legacy-of-dead.jpg/cover'),
    ('Moon Princess', 'Play''n Go', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/play-n-go/moon-princess.jpg/cover'),
    ('Reactoonz', 'Play''n Go', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/play-n-go/reactoonz.jpg/cover'),
    ('Rise of Olympus', 'Play''n Go', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/play-n-go/rise-of-olympus.jpg/cover'),
    ('Rise of Olympus 100', 'Play''n Go', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/play-n-go/rise-of-olympus-100.jpg/cover'),
    ('Big Bass Bonanza', 'Pragmatic Play', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/pragmatic-play/big-bass-bonanza.jpg/cover'),
    ('Big Bass Splash', 'Pragmatic Play', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/pragmatic-play/big-bass-splash.jpg/cover'),
    ('Bigger Bass Bonanza', 'Pragmatic Play', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/pragmatic-play/bigger-bass-bonanza.jpg/cover'),
    ('Book of the Fallen', 'Pragmatic Play', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/pragmatic-play/book-of-the-fallen.jpg/cover'),
    ('Buffalo King Megaways', 'Pragmatic Play', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/pragmatic-play/buffalo-king-megaways.jpg/cover'),
    ('Candy Blitz', 'Pragmatic Play', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/pragmatic-play/candy-blitz.jpg/cover'),
    ('Chilli Heat', 'Pragmatic Play', 'https://duelbitscdn.com/games/pragmaticexternal/ChilliHeat.webp'),
    ('Cleocatra', 'Pragmatic Play', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/pragmatic-play/cleocatra.jpg/cover'),
    ('Curse of the Werewolf Megaways', 'Pragmatic Play', 'https://luckmedia.link/pgp_curse_of_the_werewolf_megaways/thumb_3_4_custom.webp'),
    ('Fire Portals', 'Pragmatic Play', 'https://duelbitscdn.com/games/pragmaticexternal/FirePortals.webp'),
    ('Floating Dragon', 'Pragmatic Play', 'https://luckmedia.link/pgp_floating_dragon/thumb_3_4_custom.webp'),
    ('Fruit Party', 'Pragmatic Play', 'https://luckmedia.link/pgp_fruit_party/thumb_3_4_custom.webp'),
    ('Gates of Olympus', 'Pragmatic Play', 'https://luckmedia.link/pgp_gates_of_olympus/thumb_3_4_custom.webp'),
    ('Gates of Olympus 1000', 'Pragmatic Play', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/pragmatic-play/gates-of-olympus-1000.jpg/cover'),
    ('Gems Bonanza', 'Pragmatic Play', 'https://luckmedia.link/pgp_gems_bonanza/thumb_3_4_custom.webp'),
    ('Great Rhino Megaways', 'Pragmatic Play', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/pragmatic-play/great-rhino-megaways.jpg/cover'),
    ('Heist for the Golden Nuggets', 'Pragmatic Play', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/pragmatic-play/heist-for-the-golden-nuggets.jpg/cover'),
    ('Helios - Triple Sun', 'Pragmatic Play', 'https://duelbitscdn.com/games/pragmaticexternal/HeliosTripleSun.webp'),
    ('Madame Destiny Megaways', 'Pragmatic Play', 'https://luckmedia.link/pgp_madame_destiny_megaways/thumb_3_4_custom.webp'),
    ('Muertos Multiplier Megaways', 'Pragmatic Play', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/pragmatic-play/muertos-multiplier-megaways.jpg/cover'),
    ('Release the Kraken', 'Pragmatic Play', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/pragmatic-play/release-the-kraken.jpg/cover'),
    ('Starlight Princess 1000', 'Pragmatic Play', 'https://duelbitscdn.com/games/pragmaticexternal/StarlightPrincess1000.webp'),
    ('Sweet Powernudge', 'Pragmatic Play', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/pragmatic-play/sweet-powernudge.jpg/cover'),
    ('Twilight Princess', 'Pragmatic Play', 'https://duelbitscdn.com/games/pragmaticexternal/TwilightPrincess.webp'),
    ('Wild West Gold', 'Pragmatic Play', 'https://duelbitscdn.com/games/pragmaticexternal/WildWestGold.webp'),
    ('Wild West Gold Megaways', 'Pragmatic Play', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/pragmatic-play/wild-west-gold-megaways.jpg/cover'),
    ('Wolf Gold', 'Pragmatic Play', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/pragmatic-play/wolf-gold.jpg/cover'),
    ('Dinopolis', 'Push Gaming', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/push-gaming/dinopolis.jpg/cover'),
    ('Fat Banker', 'Push Gaming', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/push-gaming/fat-banker.jpg/cover'),
    ('Fat Rabbit', 'Push Gaming', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/push-gaming/fat-rabbit.jpg/cover'),
    ('Fire Hopper', 'Push Gaming', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/push-gaming/fire-hopper.jpg/cover'),
    ('Jammin'' Jars 2', 'Push Gaming', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/push-gaming/jammin-jars-2.jpg/cover'),
    ('Mount Magmas', 'Push Gaming', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/push-gaming/mount-magmas.jpg/cover'),
    ('Razor Returns', 'Push Gaming', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/push-gaming/razor-returns.jpg/cover'),
    ('Razor Shark', 'Push Gaming', 'https://luckmedia.link/psh_razor_shark/thumb_3_4_custom.webp'),
    ('Retro Tapes', 'Push Gaming', 'https://luckmedia.link/psh_retro_tapes/thumb_3_4_custom.webp'),
    ('Tiki Tumble', 'Push Gaming', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/push-gaming/tiki-tumble.jpg/cover'),
    ('Wild Swarm', 'Push Gaming', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/push-gaming/wild-swarm.jpg/cover'),
    ('Big Bad Wolf', 'Quickspin', 'https://luckmedia.link/qps_big_bad_wolf/thumb_3_4_custom.webp'),
    ('Sakura Fortune', 'Quickspin', 'https://luckmedia.link/qps_sakura_fortune/thumb_3_4_custom.webp'),
    ('Gonzo''s Quest Megaways', 'Red Tiger Gaming', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/red-tiger/gonzos-quest-megaways.jpg/cover'),
    ('Pirates'' Plenty', 'Red Tiger Gaming', 'https://luckmedia.link/rtg_pirates_plenty/thumb_3_4_custom.webp'),
    ('Temple Tumble Megaways', 'Relax Gaming', 'https://duelbitscdn.com/games/relax/TempleTumble.webp'),
    ('3 Aztec Spells', 'Spinomenal', 'https://static.raincdn.com/cdn/max-w-640/slots/spinomenal-3-aztec-spells.webp'),
    ('Esqueleto Explosivo', 'Thunderkick', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/thunderkick/esqueleto-explosivo.jpg/cover'),
    ('Esqueleto Explosivo 2', 'Thunderkick', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/thunderkick/esqueleto-explosivo-2.jpg/cover'),
    ('Pink Elephants', 'Thunderkick', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/thunderkick/pink-elephants.jpg/cover'),
    ('Raptor DoubleMax', 'Yggdrasil', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/yggdrasil/raptor-doublemax.jpg/cover'),
    ('Valley of the Gods', 'Yggdrasil', 'https://luckmedia.link/ygg_valley_of_the_gods/thumb_3_4_custom.webp'),
    ('Vikings Go Berzerk', 'Yggdrasil', 'https://imagedelivery.net/ud0nKgC6_aGi3aA3QSI9OA/finalized-game-covers/yggdrasil/vikings-go-berzerk.jpg/cover'),
    ('Vikings go to Hollywood Wild Fight Rushing Wilds', 'Yggdrasil', 'https://static.raincdn.com/cdn/max-w-640/slots/yggdrasil-vikings-go-to-hollywood-wild-fight-rushing-wilds.webp')
  ) AS art(name, provider, image_url)
 WHERE slots.key = regexp_replace(lower(art.name), '[^a-z0-9]', '', 'g') || '|' || regexp_replace(lower(art.provider), '[^a-z0-9]', '', 'g')
   AND slots.image_url IS NULL;

/*
 * Bingo copies a slot's picture when it is drawn, so draws made before the
 * picture existed need it too. Only blanks are filled.
 */
UPDATE bingo_turns t SET image_url = (
         SELECT s.image_url FROM slots s
          WHERE s.image_url IS NOT NULL
            AND (s.id = t.slot_id
                 OR (t.slot_id IS NULL AND split_part(s.key, '|', 1) = regexp_replace(lower(t.slot_name), '[^a-z0-9]', '', 'g')))
          ORDER BY s.id LIMIT 1)
 WHERE t.image_url IS NULL;
