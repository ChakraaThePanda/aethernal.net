// Fetches the Blizzard characters listed in src/data/characters.ts from the Battle.net API and
// writes src/data/generated/modern.json for the WoW page to render at build time.
//
// Needs BLIZZARD_CLIENT_ID and BLIZZARD_CLIENT_SECRET (GitHub Actions secrets in CI, or a local
// .env file). Without them it writes nothing and the page shows a notice.
//
// The character list is parsed out of characters.ts rather than imported, so this runs on plain
// Node without a TypeScript loader.

import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { download, prepareRender } from './render-figure.mjs';
import { loadRelay } from './relay.mjs';
import { keepIcons, startTalents, talentsFor } from './talents.mjs';

const ROOT = new URL('..', import.meta.url);
const OUT_DIR = new URL('src/data/generated/', ROOT);
const OUT_FILE = new URL('modern.json', OUT_DIR);
const RENDER_DIR = new URL('public/renders/', ROOT); // our copies of the character renders (lighter) and portraits
const TALENT_DIR = new URL('public/talents/', ROOT);

const { BLIZZARD_CLIENT_ID: clientId, BLIZZARD_CLIENT_SECRET: clientSecret } = process.env;
if (!clientId || !clientSecret) {
  console.warn('BLIZZARD_CLIENT_ID / BLIZZARD_CLIENT_SECRET not set, skipping modern fetch.');
  process.exit(0);
}

const charactersSrc = await readFile(new URL('src/data/characters.ts', ROOT), 'utf8');

function loadCharacterList() {
  const block = charactersSrc.match(/blizzardCharacters[^=]*=\s*\[([\s\S]*?)\];/);
  if (!block) throw new Error('Could not find blizzardCharacters in characters.ts');
  const entries = [...block[1].matchAll(/\{([^}]*)\}/g)].map((m) => {
    const obj = {};
    for (const [, key, value] of m[1].matchAll(/(\w+):\s*'([^']*)'/g)) obj[key] = value;
    return obj;
  });
  // Owners who play with SD models (SD_OWNERS) get the SD render and portrait.
  const sdOwners = [...(charactersSrc.match(/SD_OWNERS[^=]*=\s*\[([^\]]*)\]/)?.[1] ?? '').matchAll(/'([^']*)'/g)].map((m) => m[1]);
  return entries
    .map((c) => ({ game: 'modern', ...c, sd: sdOwners.includes(c.owner) }))
    .filter((c) => c.name && (c.realm || c.game === 'forever'));
}

// The keys allowed to send /played times (relayKeys in characters.ts), as { owner, key }. A list
// that doesn't read cleanly stops the deploy: published without its keys, everything saved would
// be dropped for good.
function loadRelayKeys() {
  const block = charactersSrc.match(/relayKeys[^=]*=\s*\[([\s\S]*?)\];/)?.[1];
  if (block === undefined) throw new Error('Could not find relayKeys in characters.ts');
  const keys = [...block.matchAll(/\{\s*owner:\s*'([^']+)',\s*key:\s*'([^']+)'\s*\}/g)].map(([, owner, key]) => ({ owner, key }));
  if (keys.length !== (block.match(/\{/g) ?? []).length) throw new Error("Each relayKeys line must read { owner: '...', key: '...' }");
  return keys;
}

async function getToken(region) {
  const res = await fetch(`https://oauth.battle.net/token`, {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from(`${clientId}:${clientSecret}`).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });
  if (!res.ok) throw new Error(`Token request failed (${region}): ${res.status}`);
  return (await res.json()).access_token;
}

function makeApi(token, region, namespace) {
  return async (path, ns = namespace, query = '') => {
    const url = `https://${region}.api.blizzard.com${path}?namespace=${ns}&locale=en_US${query}`;
    let res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    // Too many requests at once: Battle.net counts them per second, so wait for the next one.
    for (let tries = 0; res.status === 429 && tries < 5; tries++) {
      await new Promise((done) => setTimeout(done, 1000));
      res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    }
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`${path}: ${res.status}`);
    return res.json();
  };
}

// /played times, money and profession cooldowns sent from players' PCs (see scripts/relay.mjs).
// The game only tells a character its own playtime, so the API has none. Matched by character id
// (the end of the in-game GUID, in hex, is the profile's id), and only from a key that belongs to
// the character's owner.
const relayList = await loadRelay(loadRelayKeys(), new URL('public/relay.json', ROOT));

function findRelay(c, profile) {
  const p = relayList.find((p) => p.owner === c.owner && p.game === (c.game || 'modern')
    && parseInt(p.guid.split('-').pop(), 16) === profile.id);
  if (!p || (p.played == null && p.money == null && !p.cooldowns?.length)) return null;
  return { guid: p.guid, seconds: p.played ?? null, money: p.money ?? null, cooldowns: p.cooldowns ?? [], updated: p.updated * 1000 };
}

const rgb = (c) => (c ? `rgb(${c.r}, ${c.g}, ${c.b})` : null);

const DIFFICULTIES = ['LFR', 'NORMAL', 'HEROIC', 'MYTHIC'];

// The newest expansion's raids from the Encounter Journal, so raids nobody has set foot in still
// show (as 0/N) and a new expansion's raids appear on their own. Cached per region and namespace
// since it's the same for every character.
const journalCache = new Map();
function latestRaidTier(api, staticNs) {
  if (!journalCache.has(staticNs)) {
    journalCache.set(staticNs, (async () => {
      const index = await api('/data/wow/journal-expansion/index', staticNs);
      // The index also has a rolling "Current Season" tier; we want the newest real expansion.
      const tiers = (index?.tiers ?? []).filter((t) => !/current season/i.test(t.name));
      const newest = tiers.sort((a, b) => b.id - a.id)[0];
      if (!newest) return null;
      const expansion = await api(`/data/wow/journal-expansion/${newest.id}`, staticNs);
      // The journal files the expansion's world bosses as a "raid" named after the expansion.
      const realRaids = (expansion?.raids ?? []).filter((r) => r.name !== expansion.name);
      const raids = await Promise.all(realRaids.map(async (r) => {
        const inst = await api(`/data/wow/journal-instance/${r.id}`, staticNs);
        return {
          id: r.id,
          name: r.name,
          bosses: inst?.encounters?.length ?? 0,
          minimumLevel: inst?.minimum_level ?? 0,
          difficulties: (inst?.modes ?? []).map((m) => m.mode.type).filter((d) => DIFFICULTIES.includes(d)),
        };
      }));
      // The newest raids require the level cap, so their minimum level is the current max level.
      const maxLevel = Math.max(0, ...raids.map((r) => r.minimumLevel)) || null;
      return { expansion: expansion?.name ?? newest.name, maxLevel, raids: raids.reverse() }; // newest raid first
    })().catch((err) => (console.warn(`  journal: ${err.message}`), null)));
  }
  return journalCache.get(staticNs);
}

function buildRaids(tier, progress) {
  // Character progress keyed by journal instance id, across every expansion it has kills in.
  const byInstance = new Map();
  for (const exp of progress?.expansions ?? []) {
    for (const inst of exp.instances) byInstance.set(inst.instance.id, inst);
  }

  if (!tier) {
    // Journal unavailable: fall back to whatever the character's latest expansion shows.
    const exp = progress?.expansions?.at(-1);
    if (!exp) return null;
    tier = {
      expansion: exp.expansion.name,
      raids: exp.instances.map((i) => ({
        id: i.instance.id,
        name: i.instance.name,
        bosses: i.modes[0]?.progress.total_count ?? 0,
        difficulties: i.modes.map((m) => m.difficulty.type),
      })).reverse(),
    };
  }

  return {
    expansion: tier.expansion,
    raids: tier.raids.map((raid) => {
      const modes = byInstance.get(raid.id)?.modes ?? [];
      const difficulties = raid.difficulties.length ? raid.difficulties : DIFFICULTIES;
      return {
        name: raid.name,
        progress: DIFFICULTIES.filter((d) => difficulties.includes(d)).map((d) => {
          const m = modes.find((x) => x.difficulty.type === d);
          return {
            difficulty: d,
            killed: m?.progress.completed_count ?? 0,
            total: m?.progress.total_count ?? raid.bosses,
          };
        }),
      };
    }),
  };
}

// The current Mythic+ season from the game data API (dynamic namespace), so the label follows
// new seasons on its own. Cached per namespace since it's the same for every character.
const seasonCache = new Map();
function currentKeystoneSeason(api, dynamicNs) {
  if (!seasonCache.has(dynamicNs)) {
    seasonCache.set(dynamicNs, (async () => {
      const index = await api('/data/wow/mythic-keystone/season/index', dynamicNs);
      const id = index?.current_season?.id;
      if (!id) return null;
      // The season itself doesn't list its dungeons, but each connected realm has one current
      // leaderboard per dungeon in the rotation, so any realm's leaderboard index gives the list.
      const [season, realms] = await Promise.all([
        api(`/data/wow/mythic-keystone/season/${id}`, dynamicNs),
        api('/data/wow/connected-realm/index', dynamicNs).catch(() => null),
      ]);
      const realmId = realms?.connected_realms?.[0]?.href?.match(/connected-realm\/(\d+)/)?.[1];
      const boards = realmId
        ? await api(`/data/wow/connected-realm/${realmId}/mythic-leaderboard/index`, dynamicNs).catch(() => null)
        : null;
      const dungeons = (boards?.current_leaderboards ?? []).map((b) => ({ id: b.id, name: b.name }));
      // Blizzard names it 'Mythic+ Dungeons (Midnight Season 2)'; the card only wants 'Midnight Season 2'.
      const raw = season?.season_name ?? '';
      const name = (raw.match(/\(([^)]+)\)/)?.[1] ?? raw.replace(/^mythic\+?\s*(dungeons)?\s*[:-]?\s*/i, '')).trim() || null;
      return { id, name, dungeons };
    })().catch((err) => (console.warn(`  keystone season: ${err.message}`), null)));
  }
  return seasonCache.get(dynamicNs);
}

// Picture of an item or gem. Cached per namespace, since characters share a lot of them.
const iconCache = new Map();
function itemIcon(api, staticNs, id) {
  const key = `${staticNs} ${id}`;
  if (!iconCache.has(key)) {
    iconCache.set(key, api(`/data/wow/media/item/${id}`, staticNs)
      .then((media) => media?.assets?.find((a) => a.key === 'icon')?.value ?? null)
      .catch((err) => (console.warn(`  icon: ${err.message}`), null)));
  }
  return iconCache.get(key);
}

// An enchant's text without the game's own codes for colors and quality icons:
// "Enchanted: Enchant Boots - Farstrider's Hunt |A:...|a" is "Enchant Boots - Farstrider's Hunt".
const enchantText = (enchant) => (enchant?.display_string ?? '')
  .replace(/\|A:.*?\|a|\|cn\w+:|\|c[0-9a-f]{8}|\|r/gi, '')
  .replace(/^Enchanted:\s*/, '')
  .trim();
// As shown under the item: "Farstrider's Hunt".
const enchantName = (text) => text.replace(/^Enchant [\w\s]+? - /, '') || null;

// Enchanting scrolls with this name, as { full name: [ids, lowest quality first] }. The search matches
// any of the words, so there can be several pages of other items.
async function findScrolls(api, staticNs, name) {
  const scrolls = {};
  for (let page = 1, pages = 1; page <= pages; page++) {
    const found = await api('/data/wow/search/item', staticNs, `&orderby=id&_pageSize=1000&_page=${page}&name.en_US=${encodeURIComponent(name)}`);
    pages = Math.min(found?.pageCount ?? 1, 10);
    for (const { data } of found?.results ?? []) {
      const full = data.name.en_US;
      if (full.startsWith('Enchant ') && full.endsWith(` - ${name}`)) (scrolls[full] ??= []).push(data.id);
    }
  }
  for (const ids of Object.values(scrolls)) ids.sort((a, b) => a - b);
  return scrolls;
}

// What puts an enchant on, for its tooltip: "item=244641" or "spell=13501" on Wowhead. Forever names
// enchanting scrolls that only exist on its test realm, so those become the enchanter's spell. Newer
// enchants don't say what it is, so their scroll is looked up by name: there's one per quality, and the
// text says which. Null when there's no name to look for ("+315 Haste") or no telling which one it is.
const enchantCache = new Map();
const cachedEnchant = (key, find) => {
  if (!enchantCache.has(key)) enchantCache.set(key, find().catch((err) => (console.warn(`  enchant: ${err.message}`), null)));
  return enchantCache.get(key);
};
async function enchantLink(api, staticNs, enchant) {
  const source = enchant?.source_item;
  if (source?.id) {
    if (!staticNs.includes('forever') || !source.name?.startsWith('Enchant ')) return `item=${source.id}`;
    const scroll = await cachedEnchant(`${staticNs} ${source.id}`, () => api(`/data/wow/item/${source.id}`, staticNs));
    const spell = scroll?.preview_item?.spells?.[0]?.spell?.id;
    return spell ? `spell=${spell}` : null;
  }
  const text = enchantText(enchant), name = enchantName(text);
  if (!name || /^\+?\d/.test(name)) return null;
  const scrolls = await cachedEnchant(`${staticNs} ${name}`, () => findScrolls(api, staticNs, name)) ?? {};
  const all = Object.values(scrolls);
  const ids = scrolls[text] ?? (all.length === 1 ? all[0] : []);
  const quality = Number(/Quality-(?:\d+-)?Tier(\d)/.exec(enchant.display_string)?.[1] ?? 1);
  return ids[quality - 1] ? `item=${ids[quality - 1]}` : null;
}

async function buildItem(api, staticNs, item) {
  const enchant = item.enchantments?.find((e) => e.enchantment_slot?.type === 'PERMANENT');
  const [icon, enchantedWith, ...gems] = await Promise.all([
    itemIcon(api, staticNs, item.item.id),
    enchantLink(api, staticNs, enchant),
    ...(item.sockets ?? []).map(async (s) => (s.item?.id ? { id: s.item.id, name: s.item.name, icon: await itemIcon(api, staticNs, s.item.id) } : null)),
  ]);
  return {
    slot: item.slot.name,
    name: item.name,
    id: item.item.id,
    icon,
    quality: item.quality.type,
    itemLevel: item.level?.value ?? null,
    // What Wowhead needs to show the item as worn (upgrades, Timewalking scaling, enchant, gems).
    bonus: item.bonus_list ?? [],
    enchant: enchant?.enchantment_id ?? null,
    enchantName: enchantName(enchantText(enchant)),
    enchantLink: enchantedWith,
    gems, // null for an empty socket
  };
}

// Primary professions, then secondary ones (Cooking, Fishing, ...). Modern splits each profession
// into one skill line per expansion, so it shows the newest tier the character has; Classic-style
// profiles (Forever) put the skill on the profession itself.
function buildProfessions(data) {
  const entry = (p, secondary) => {
    const tier = [...(p.tiers ?? [])].sort((a, b) => (b.tier?.id ?? 0) - (a.tier?.id ?? 0))[0];
    const skill = tier?.skill_points ?? p.skill_points;
    if (skill == null) return null;
    return {
      name: p.profession.name,
      tier: tier?.tier?.name ?? null,
      skill,
      max: tier?.max_skill_points ?? p.max_skill_points ?? null,
      secondary,
    };
  };
  const byName = (a, b) => a.name.localeCompare(b.name);
  const list = [
    ...(data?.primaries ?? []).map((p) => entry(p, false)).filter(Boolean).sort(byName),
    ...(data?.secondaries ?? []).map((p) => entry(p, true)).filter(Boolean).sort(byName),
  ];
  return list.length ? list : null;
}

function buildMythicPlus(keystone, season, current) {
  const rotation = current?.dungeons ?? [];
  if (!keystone?.current_mythic_rating && !rotation.length) return null;
  // Older seasons listed a Fortified and a Tyrannical run per dungeon; keep the better one.
  const best = new Map();
  for (const run of season?.best_runs ?? []) {
    const rating = run.map_rating ?? run.mythic_rating;
    const prev = best.get(run.dungeon.id);
    if (!prev || (rating?.rating ?? 0) > prev.rating) {
      best.set(run.dungeon.id, {
        dungeon: run.dungeon.name,
        level: run.keystone_level,
        timed: run.is_completed_within_time,
        rating: Math.round(rating?.rating ?? 0),
        color: rgb(rating?.color),
      });
    }
  }
  return {
    season: current?.name ?? null,
    value: keystone?.current_mythic_rating ? Math.round(keystone.current_mythic_rating.rating) : null,
    color: rgb(keystone?.current_mythic_rating?.color),
    // Every dungeon in this season's rotation, best runs first, then the ones not done yet
    // (level null) by name. Without a rotation, just the dungeons the character has run.
    runs: [
      ...[...best.values()].sort((a, b) => b.rating - a.rating),
      ...rotation.filter((d) => !best.has(d.id))
        .map((d) => ({ dungeon: d.name, level: null, timed: false, rating: null, color: null }))
        .sort((a, b) => a.dungeon.localeCompare(b.dungeon)),
    ],
  };
}

// Modern characters live at /{realm}/{name}. Forever has no realms: the path is just a slug of
// the full name, spaces turned into hyphens ('Monsieur Fish' -> 'monsieur-fish').
const characterSlug = (name) => encodeURIComponent(name.toLowerCase().trim().replace(/\s+/g, '-'));

function armoryUrl(c) {
  const slug = characterSlug(c.name);
  return c.game === 'forever'
    ? `https://worldofwarcraft.blizzard.com/en-${c.region}/forever/${c.region}/armory/character/${slug}`
    : `https://worldofwarcraft.blizzard.com/en-${c.region}/character/${c.region}/${c.realm}/${slug}`;
}

// A guild's Armory page. On Modern the guild can live on another realm of a connected group (a
// Stormrage character in a Frostwolf guild), so the realm comes from the guild, not the character.
function guildUrl(c, guild) {
  if (!guild?.name) return null;
  const slug = characterSlug(guild.name);
  if (c.game === 'forever') return `https://worldofwarcraft.blizzard.com/en-${c.region}/forever/${c.region}/armory/guild/${slug}`;
  const realm = guild.realm?.slug ?? c.realm;
  return realm ? `https://worldofwarcraft.blizzard.com/en-${c.region}/guild/${c.region}/${realm}/${slug}` : null;
}

// The render as the page shows it: { figure, render }, with our lighter copy when it could be made. The
// file is named after its content, so browsers keep it until the character looks different.
async function renderFor(url) {
  const art = await prepareRender(url);
  if (!art) return null;
  const file = `${createHash('sha256').update(art.webp).digest('hex').slice(0, 16)}.webp`;
  await writeFile(new URL(file, RENDER_DIR), art.webp);
  return { figure: art.figure, render: `/renders/${file}` };
}

// Our copy of the portrait. Its name stays the same when the character changes, so pages left open keep
// finding it after a later deploy.
async function avatarFor(url) {
  const picture = url && await download(url);
  if (!picture) return null;
  const file = `${createHash('sha256').update(url).digest('hex').slice(0, 16)}.jpg`;
  await writeFile(new URL(file, RENDER_DIR), picture);
  return `/renders/${file}`;
}

async function fetchCharacter(api, c) {
  const base = `/profile/wow/character/${c.realm ? `${c.realm}/` : ''}${characterSlug(c.name)}`;
  const profile = await api(base);
  if (!profile) return { ...c, error: 'Character not found (it may need to log in once, or be level 10+).' };

  const settle = (p) => p.catch((err) => (console.warn(`  ${c.name}: ${err.message}`), null));
  const staticNs = (c.namespace || `profile-${c.region}`).replace(/^profile-/, 'static-');
  const dynamicNs = staticNs.replace(/^static-/, 'dynamic-');
  const [media, equipment, keystone, raids, tier, specs, currentSeason, professions] = await Promise.all([
    settle(api(`${base}/character-media`)),
    settle(api(`${base}/equipment`)),
    settle(api(`${base}/mythic-keystone-profile`)),
    settle(api(`${base}/encounters/raids`)),
    latestRaidTier(api, staticNs),
    settle(api(`${base}/specializations`).catch(() => api(`${base}/specializations`))), // without them there are no talents
    currentKeystoneSeason(api, dynamicNs),
    settle(api(`${base}/professions`)),
  ]);
  // Forever profiles have no active_spec; the active one is among the specializations.
  const activeSpec = profile.active_spec?.name
    // A group lists every tree with points in it, in tree order; the spec is the one with the most.
    ?? specs?.specialization_groups?.find((g) => g.is_active)?.specializations
      ?.reduce((best, s) => (!best || (s.spent_points ?? 0) > (best.spent_points ?? 0) ? s : best), null)
      ?.specialization?.name
    ?? null;
  // Per-dungeon best runs live on the season endpoint. Use the current season when the game data
  // API gives it (no runs there yet means none this season), else the character's newest season.
  const seasonId = currentSeason?.id ?? keystone?.seasons?.map((s) => s.id).sort((a, b) => b - a)[0];
  const season = seasonId ? await settle(api(`${base}/mythic-keystone-profile/season/${seasonId}`)) : null;
  const asset = (key) => media?.assets?.find((a) => a.key === key)?.value ?? null;
  // SD models only exist on Forever; anywhere else (or if it's missing) the HD one is used.
  const original = (c.sd && asset('main-sd-raw')) || asset('main-raw') || asset('main');
  const portrait = (c.sd && asset('avatar-sd')) || asset('avatar');
  const [art, avatar, talents] = await Promise.all([settle(renderFor(original)), settle(avatarFor(portrait)),
    settle(talentsFor(api, staticNs, c, specs, profile.active_spec?.id, TALENT_DIR))]);

  return {
    // Forever splits the name: name is the first name, surname the last.
    name: [profile.name, profile.surname].filter(Boolean).join(' '),
    owner: c.owner,
    game: c.game || 'modern',
    realm: profile.realm?.name ?? null,
    ruleset: profile.ruleset?.name ?? c.ruleset ?? null,
    level: profile.level,
    faction: profile.faction?.type ?? null, // 'ALLIANCE' or 'HORDE' (or 'NEUTRAL'), for the gold per faction
    race: profile.race.name,
    gender: profile.gender?.name ?? null, // for the race icon when there's no avatar
    className: profile.character_class.name,
    spec: activeSpec,
    guild: profile.guild?.name ?? null,
    guildUrl: guildUrl(c, profile.guild),
    itemLevel: profile.equipped_item_level ?? profile.average_item_level ?? null,
    id: profile.id, // the page matches what players' PCs send by it (see findRelay)
    lastLogin: profile.last_login_timestamp ?? null,
    relay: findRelay(c, profile),
    avatar: avatar ?? portrait,
    render: art?.render ?? original,
    original, // for pages opened before a later deploy replaced our copy
    figure: art?.figure ?? null, // where the character stands in the render (see render-figure.mjs)
    maxLevel: tier?.maxLevel ?? null,
    mythicPlus: buildMythicPlus(keystone, season, currentSeason),
    raids: buildRaids(tier, raids),
    equipment: await Promise.all((equipment?.equipped_items ?? []).map((item) => buildItem(api, staticNs, item))),
    professions: buildProfessions(professions),
    talents, // the address of their trees (see talents.mjs)
    profileUrl: armoryUrl(c),
  };
}

await rm(RENDER_DIR, { recursive: true, force: true });
await mkdir(RENDER_DIR, { recursive: true });
await startTalents(TALENT_DIR);

const characters = loadCharacterList();
const tokens = {};
const results = [];
for (const c of characters) {
  try {
    tokens[c.region] ??= await getToken(c.region);
    const api = makeApi(tokens[c.region], c.region, c.namespace || `profile-${c.region}`);
    console.log(`Fetching ${c.name}${c.realm ? `-${c.realm}` : ''} (${c.namespace})`);
    // One more try after a hiccup: a missing character also drops out of its owner's totals.
    results.push(await fetchCharacter(api, c).catch(async (err) => {
      console.warn(`  ${c.name}: ${err.message}, trying again`);
      await new Promise((done) => setTimeout(done, 2000));
      return fetchCharacter(api, c);
    }));
  } catch (err) {
    console.warn(`  ${c.name}: ${err.message}`);
    results.push({ ...c, error: 'Could not reach the Battle.net API.' });
  }
}

await keepIcons(TALENT_DIR);
await mkdir(OUT_DIR, { recursive: true });
await writeFile(OUT_FILE, JSON.stringify({ characters: results }, null, 2));
console.log(`Wrote ${results.length} character(s) to src/data/generated/modern.json`);
