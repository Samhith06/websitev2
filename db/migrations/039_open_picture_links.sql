/* -------------------------------------------------------------------------- */
/* Slot pictures that load everywhere                                         */
/* -------------------------------------------------------------------------- */

/*
 * About 600 pictures from the BonusHunt feed were linked through 1win.com,
 * which refuses some networks, so there those slots showed initials. Each link
 * only wraps a picture on another host, which is used directly from here on:
 *
 *   https://1win.com/.../plain/https://v1.bundlecdn.com/x.png@webp
 *     becomes https://v1.bundlecdn.com/x.png
 *
 * `pictureOrNull` in lib/bonushunt.ts does the same to new ones. The games keep
 * their own copy of a slot's picture, so those are put right as well.
 */
UPDATE slots SET image_url = substring(image_url FROM '/plain/(https://[^@]+)')
 WHERE image_url ~ '^https://1win\.com/.*/plain/https://[^@]+';
UPDATE hunt_bonuses SET image_url = substring(image_url FROM '/plain/(https://[^@]+)')
 WHERE image_url ~ '^https://1win\.com/.*/plain/https://[^@]+';
UPDATE bingo_turns SET image_url = substring(image_url FROM '/plain/(https://[^@]+)')
 WHERE image_url ~ '^https://1win\.com/.*/plain/https://[^@]+';
UPDATE koth_turns SET image_url = substring(image_url FROM '/plain/(https://[^@]+)')
 WHERE image_url ~ '^https://1win\.com/.*/plain/https://[^@]+';
UPDATE raid_turns SET image_url = substring(image_url FROM '/plain/(https://[^@]+)')
 WHERE image_url ~ '^https://1win\.com/.*/plain/https://[^@]+';
UPDATE battle_turns SET image_url = substring(image_url FROM '/plain/(https://[^@]+)')
 WHERE image_url ~ '^https://1win\.com/.*/plain/https://[^@]+';
UPDATE tourney_turns SET image_url = substring(image_url FROM '/plain/(https://[^@]+)')
 WHERE image_url ~ '^https://1win\.com/.*/plain/https://[^@]+';

/* Two of them carry a "pre-release" ribbon and have a clean cover elsewhere. */
UPDATE slots SET image_url = art.image_url
  FROM (VALUES
    ('willywildwing|hacksawgaming', 'https://luckmedia.link/hcw_willy_wildwing/thumb_3_4_custom.webp'),
    ('mrferretheist|belatra', 'https://static.raincdn.com/cdn/max-w-640/slots/belatra-mr-ferret-heist.webp')
  ) AS art(key, image_url)
 WHERE slots.key = art.key AND slots.image_url LIKE 'https://v1.bundlecdn.com/%';
