// Shared WoW display helpers for the WoW page and the home page.

const CLASS_COLORS: Record<string, string> = {
  'Warrior': '#c69b6d',
  'Paladin': '#f48cba',
  'Hunter': '#aad372',
  'Rogue': '#fff468',
  'Priest': '#ffffff',
  'Death Knight': '#c41e3a',
  'Shaman': '#0070dd',
  'Mage': '#3fc7eb',
  'Warlock': '#8788ee',
  'Monk': '#00ff98',
  'Druid': '#ff7c0a',
  'Demon Hunter': '#a330c9',
  'Evoker': '#33937f',
};

// Owners who come first on the WoW page, in this order.
export const PRIORITY_OWNERS = ['Pat', 'Mimi'];

// Links name a game, a person and one of their characters: /wow/forever/will/selven-iam/. Each is a page of
// its own, so sharing it shows that character. Characters on the Aethernal server aren't known when the site
// is built, so theirs go after a #: /wow/#aethernal+will+selven.
export const placeUrl = (...parts: string[]) => {
  const p = parts.filter(Boolean).map((s) => encodeURIComponent(s.toLowerCase()));
  return p[0] === 'aethernal' ? `/wow/#${p.join('+')}` : `/wow/${p.map((s) => `${s}/`).join('')}`;
};
export const ownerUrl = (tab: string, owner?: string | null) => placeUrl(tab, owner || 'Others');

type Rostered = { level?: number | null; owner?: string | null; name: string };
export interface OwnerGroup<T> { owner: string; chars: T[] }

// The WoW page shows one group per person. Pat & Mimi's come first (PRIORITY_OWNERS order), then
// friends' groups, alphabetically. Inside a group: highest level first, then by name.
export function groupByOwner<T extends Rostered>(chars: T[]): { core: OwnerGroup<T>[]; friends: OwnerGroup<T>[] } {
  const byOwner = new Map<string, T[]>();
  const sorted = [...chars].sort((a, b) => ((b.level ?? 0) - (a.level ?? 0)) || a.name.localeCompare(b.name));
  for (const c of sorted) {
    const owner = c.owner || 'Others';
    if (!byOwner.has(owner)) byOwner.set(owner, []);
    byOwner.get(owner)!.push(c);
  }
  const groups = [...byOwner].map(([owner, list]) => ({ owner, chars: list }));
  return {
    core: PRIORITY_OWNERS.flatMap((o) => groups.filter((g) => g.owner === o)),
    friends: groups.filter((g) => !PRIORITY_OWNERS.includes(g.owner)).sort((a, b) => a.owner.localeCompare(b.owner)),
  };
}

// Everyone's characters in one game, each with the `key` that names it in links: its name, with the realm
// added when one person has the same name twice.
export const nameSlug = (s: string) => s.toLowerCase().replace(/\s+/g, '-');
export function keyedGroups(roster: any[]): OwnerGroup<any>[] {
  const { core, friends } = groupByOwner(roster);
  return [...core, ...friends].map(({ owner, chars }) => {
    const seen = new Set<string>(), names = chars.map((c) => nameSlug(c.name));
    return { owner, chars: chars.map((c, i) => {
      let key = names.indexOf(names[i]) === names.lastIndexOf(names[i]) ? names[i] : nameSlug(`${c.name} ${c.realm ?? c.ruleset ?? ''}`.trim());
      while (seen.has(key)) key += '-2';
      seen.add(key);
      return { ...c, key };
    }) };
  });
}

// When a character was last played (0: not known). Their player's Relay often says so before Battle.net does.
export const playedAt = (c: any): number => Math.max(c.lastLogin ?? 0, c.relay?.updated ?? 0);
// Who a person shows as, and opens on: the character they played last (the first in their list if that's not known).
export const lastPlayed = (chars: any[]) => chars.reduce((a, b) => (playedAt(b) > playedAt(a) ? b : a));

export const classColor = (name: string) => CLASS_COLORS[name] ?? 'var(--text)';

// Battle.net quality types and AzerothCore quality ids, both mapped to the --qN CSS variables.
const QUALITY_TYPES = ['POOR', 'COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY', 'ARTIFACT', 'HEIRLOOM'];
export const qualityVar = (q: string | number) =>
  `var(--q${typeof q === 'number' ? q : Math.max(0, QUALITY_TYPES.indexOf(q))})`;

// Wowhead icons, for characters without a Blizzard picture.
const ICONS = 'https://wow.zamimg.com/images/wow/icons/large';
// No name: the question mark.
export const iconUrl = (name = 'inv_misc_questionmark') => `${ICONS}/${name}.jpg`;
const slug = (s: string) => s.toLowerCase().replace(/\s+/g, '');
export const classIconUrl = (className: string) => iconUrl(`classicon_${slug(className)}`);
// Race as shown under the name. The Skyborne races ("High Order Skyborne", ...) are too long for one
// line, so their prefix is cut to its initial: "H Skyborne".
export function raceLabel(race?: string | null): string {
  const r = race ?? '';
  const m = /^(\w)\w*(?: \w+)* (Skyborne)$/.exec(r);
  return m ? `${m[1]} ${m[2]}` : r;
}

// One line about a character: "Level 60 Human Fury Warrior of <Coureurs des Bois>".
export const summary = (c: any) =>
  `Level ${c.level} ${[raceLabel(c.race), c.spec, c.className].filter(Boolean).join(' ')}${c.guild ? ` of <${c.guild}>` : ''}`;

// Forever rulesets, shown in place of the realm. The API's ruleset name (or the
// fallback in characters.ts) is mapped to one of: PVE, PVP, RP-PVE, RP-PVP, Hardcore.
export function rulesetLabel(ruleset?: string | null): string | null {
  if (!ruleset) return null;
  const r = ruleset.toLowerCase();
  if (r.includes('hardcore')) return 'Hardcore';
  const rp = /^rp|\brp\b|role.?play/.test(r);
  const pvp = r.includes('pvp');
  if (rp) return pvp ? 'RP-PVP' : 'RP-PVE';
  return pvp ? 'PVP' : 'PVE';
}

// Dates on the characters: "Nov 26, 2026", Eastern time.
export const cardDate = (t: number) =>
  new Date(t).toLocaleDateString('en-CA', { dateStyle: 'medium', timeZone: 'America/Toronto' });
export const lastSeenLabel = (t: number) => `Last seen ${cardDate(t)}`;

// /played as shown on the page: "34d 6h", or "5h 12m" under a day.
export function playedLabel(seconds: number): string {
  const d = Math.floor(seconds / 86400), h = Math.floor(seconds / 3600) % 24, m = Math.floor(seconds / 60) % 60;
  return d ? `${d}d ${h}h` : `${h}h ${m}m`;
}

// Time left on a profession cooldown, in its two largest units: "2d 06h", "7h 04m", "12m 05s",
// "45s", or "Ready".
export function cooldownLabel(seconds: number): string {
  const s = Math.ceil(seconds);
  if (s <= 0) return 'Ready';
  const d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  if (d) return `${d}d ${two(h)}h`;
  if (h) return `${h}h ${two(m)}m`;
  return m ? `${m}m ${two(s % 60)}s` : `${s}s`;
}

// Money as the game shows it, from copper: gold, silver and copper with their coin icons, starting
// at the largest coin the character has (so 5s 20c has no gold).
const COIN = 'https://wow.zamimg.com/images/icons/money-';
export function moneyParts(copper: number) {
  const parts = [
    { amount: Math.floor(copper / 10000), coin: 'gold' },
    { amount: Math.floor(copper / 100) % 100, coin: 'silver' },
    { amount: copper % 100, coin: 'copper' },
  ];
  const first = parts.findIndex((p) => p.amount > 0);
  return parts.slice(first < 0 ? 2 : first).map((p) => ({ ...p, text: p.amount.toLocaleString('en-US'), icon: `${COIN}${p.coin}.gif` }));
}

// A person's totals on the WoW page, summed over their characters in one game: time played, money,
// and money per faction (only factions with a character sharing it). Null where nothing is shared.
const FACTIONS = [
  { type: 'ALLIANCE', name: 'Alliance', icon: `${ICONS}/ui_alliance_7legionmedal.jpg` },
  { type: 'HORDE', name: 'Horde', icon: `${ICONS}/ui_hordeicon.jpg` },
];
type Shared = { faction?: string | null; relay?: { seconds: number | null; money: number | null } | null };
export function groupTotals(chars: Shared[]) {
  const sum = (values: (number | null | undefined)[]) => {
    const shared = values.filter((v) => v != null);
    return shared.length ? shared.reduce((a, b) => a + b, 0) : null;
  };
  const money = (list: Shared[]) => sum(list.map((c) => c.relay?.money));
  return {
    seconds: sum(chars.map((c) => c.relay?.seconds)),
    money: money(chars),
    factions: FACTIONS.flatMap((f) => {
      const total = money(chars.filter((c) => c.faction === f.type));
      return total == null ? [] : [{ ...f, money: total }];
    }),
  };
}
