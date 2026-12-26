// Shared WoW display helpers for the modern (build-time) and Aethernal (browser) widgets.

export const CLASS_COLORS: Record<string, string> = {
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

// Owners whose groups come first on the WoW page, in this order, and start open.
export const PRIORITY_OWNERS = ['Pat', 'Mimi'];

// Link to a person's box on the WoW page, on a game's tab: /wow/#forever+pat (read by fromHash in wow.astro).
export const ownerUrl = (tab: string, owner?: string | null) =>
  `/wow/#${[tab, owner || 'Others'].map((s) => encodeURIComponent(s.toLowerCase())).join('+')}`;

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

export const classColor = (name: string) => CLASS_COLORS[name] ?? 'var(--text)';

// Battle.net quality types and AzerothCore quality ids, both mapped to the --qN CSS variables.
const QUALITY_TYPES = ['POOR', 'COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY', 'ARTIFACT', 'HEIRLOOM'];
export const qualityVar = (q: string | number) =>
  `var(--q${typeof q === 'number' ? q : Math.max(0, QUALITY_TYPES.indexOf(q))})`;

// Wowhead icons for characters without a Blizzard render (the Aethernal server, and Forever,
// whose character-media endpoint doesn't answer yet).
const ICONS = 'https://wow.zamimg.com/images/wow/icons/large';
const slug = (s: string) => s.toLowerCase().replace(/\s+/g, '');
export const classIconUrl = (className: string) => `${ICONS}/classicon_${slug(className)}.jpg`;
// Wowhead names a few race icons differently from the race: Undead is 'scourge', and every
// Skyborne race ("High Order Skyborne", ...) shares the 'skyborne' icon.
const raceIconSlug = (race: string) =>
  race === 'Undead' ? 'scourge' : / Skyborne$/.test(race) ? 'skyborne' : slug(race);
export const raceIconUrl = (race: string, gender?: string | null) =>
  `${ICONS}/race_${raceIconSlug(race)}_${gender === 'Female' ? 'female' : 'male'}.jpg`;

// Race as shown on the cards. The Skyborne races ("High Order Skyborne", ...) are too long for the
// card's one-line subtitle, so their prefix is cut to its initial: "H Skyborne".
export function raceLabel(race?: string | null): string {
  const r = race ?? '';
  const m = /^(\w)\w*(?: \w+)* (Skyborne)$/.exec(r);
  return m ? `${m[1]} ${m[2]}` : r;
}

// Forever rulesets, shown on the card in place of the realm. The API's ruleset name (or the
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

// Equipment in character-window order: the left column, the right column, then weapons. Battle.net
// and AzerothCore name some slots differently ('Shoulders'/'Shoulder', 'Ring 1'/'Finger'), so the
// name is normalized first. Both list rings and trinkets in order, and the sort is stable.
const PANE_ORDER = [
  'head', 'neck', 'shoulder', 'back', 'chest', 'shirt', 'tabard', 'wrist',
  'hands', 'waist', 'legs', 'feet', 'finger', 'trinket',
  'main hand', 'off hand', 'ranged',
];
const paneIndex = (slot: string) => {
  const s = slot.toLowerCase().replace(/\s*\d+$/, '').replace(/^shoulders$/, 'shoulder').replace(/^ring$/, 'finger');
  const i = PANE_ORDER.indexOf(s);
  return i < 0 ? PANE_ORDER.length : i;
};
export const sortEquipment = <T extends { slot: string }>(items: T[]): T[] =>
  [...items].sort((a, b) => paneIndex(a.slot) - paneIndex(b.slot));

// Dates on the character cards: "Nov 26, 2026", Eastern time.
export const cardDate = (t: number) =>
  new Date(t).toLocaleDateString('en-CA', { dateStyle: 'medium', timeZone: 'America/Toronto' });
export const lastSeenLabel = (t: number) => `Last seen ${cardDate(t)}`;

// /played as shown on the cards: "34d 6h", or "5h 12m" under a day.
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

// When a cooldown is ready, for its tooltip: "Dec 22, 2026, 2:15 p.m.", Eastern time.
export const readyAtLabel = (t: number) =>
  new Date(t).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Toronto' });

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
type Shared = { faction?: string | null; played?: { seconds: number | null; money: number | null } | null };
export function groupTotals(chars: Shared[]) {
  const sum = (values: (number | null | undefined)[]) => {
    const shared = values.filter((v) => v != null);
    return shared.length ? shared.reduce((a, b) => a + b, 0) : null;
  };
  const money = (list: Shared[]) => sum(list.map((c) => c.played?.money));
  return {
    seconds: sum(chars.map((c) => c.played?.seconds)),
    money: money(chars),
    factions: FACTIONS.flatMap((f) => {
      const total = money(chars.filter((c) => c.faction === f.type));
      return total == null ? [] : [{ ...f, money: total }];
    }),
  };
}
