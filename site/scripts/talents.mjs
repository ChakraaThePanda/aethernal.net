// Talent trees with a character's picks, for the WoW page. Each character gets a file of its own in
// public/talents/, which the page only loads when the trees are opened.
//
// Battle.net has the trees (places, links and what each rank says) in its game data, and the picks on
// the character. Forever's classes have three trees of their own. Modern has a class, a hero and a spec
// tree per spec, and lists other hero talents among the class and spec ones, which are left out.

import { mkdir, rm, writeFile } from 'node:fs/promises';

// There are thousands of icons and they hardly ever change, so each deploy takes them from the one before,
// and looks them all up again once they're a week old.
const ICONS = 'icons.json', LAST_ICONS = `https://aethernal.net/talents/${ICONS}`, KEEP_MS = 7 * 86_400_000;
let known = { made: Date.now(), icons: {} };
const used = {};

const AT_ONCE = 25; // icon lookups at a time: Battle.net allows 100 requests a second

// The talent on its own under a modern spec tree takes 4 points, in stages of 1, 2 and 1 that each do
// something else. The tree only knows the first stage; the picks list each one they have.
const CAPSTONE_POINTS = 4;
const CAPSTONE_ROW = 10; // right under the rest, in the same place in every spec

const settled = (promise, what) => promise.catch((err) => (console.warn(`  ${what}: ${err.message}`), null));
const cache = new Map();
const once = (key, make) => {
  // One more try after a hiccup, and the next character asks again if that fails too.
  if (!cache.has(key)) cache.set(key, make().catch(make).catch((err) => { cache.delete(key); throw err; }));
  return cache.get(key);
};

const index = (api, ns) => once(`index ${ns}`, () => api('/data/wow/talent-tree/index', ns).then((d) => d.spec_talent_trees.map(({ key, name }) => {
  const [, tree, spec] = key.href.match(/talent-tree\/(\d+)\/playable-specialization\/(\d+)/);
  return { tree, spec: Number(spec), name };
})));
const layout = (api, ns, { tree, spec }) => once(`tree ${ns} ${spec}`, () => api(`/data/wow/talent-tree/${tree}/playable-specialization/${spec}`, ns));

// Waits its turn, so a big tree doesn't ask for all its icons at once.
let running = 0;
const queue = [];
async function inTurn(job) {
  if (running >= AT_ONCE) await new Promise((go) => queue.push(go));
  else running++;
  try { return await job(); } finally { if (queue.length) queue.shift()(); else running--; }
}
const icon = (api, ns, spell) => once(`icon ${ns} ${spell}`, async () => {
  const key = `${ns} ${spell}`, ask = () => api(`/data/wow/media/spell/${spell}`, ns);
  const found = known.icons[key] ?? (await settled(inTurn(() => ask().catch(ask)), 'talent icon'))?.assets?.find((a) => a.key === 'icon')?.value ?? null;
  if (found) used[key] = found;
  return found;
});

// What a tooltip shows. Its texts are one per rank.
const about = async (api, ns, tip, texts) => ({
  name: tip.talent?.name ?? tip.spell_tooltip.spell.name,
  icon: await icon(api, ns, tip.spell_tooltip.spell.id),
  cast: tip.spell_tooltip.cast_time ?? null,
  cost: tip.spell_tooltip.power_cost ?? null,
  range: tip.spell_tooltip.range ?? null,
  cooldown: tip.spell_tooltip.cooldown ?? null,
  texts,
});

// One tree, its talents placed on a grid that starts at 0. `slot` is its place from left to right, the same
// in every spec. `picked` gives a talent's rank and the armory's own tooltip for it, if it was picked.
async function drawTree(api, ns, slot, name, nodes, picked, capstone = null) {
  const real = nodes.filter((n) => n.ranks?.some((r) => r.tooltip || r.choice_of_tooltips));
  if (!real.length) return null;
  const left = Math.min(...real.map((n) => n.raw_position_x)), top = Math.min(...real.map((n) => n.raw_position_y));
  const place = (at, from) => Math.round((at - from) / 300) / 2; // some sit halfway between two columns
  const where = (n) => [place(n.raw_position_x, left), n === capstone ? CAPSTONE_ROW : place(n.raw_position_y, top)];
  // Some places have a version of the talent per spec: the picked one counts, or else the first.
  const spots = new Map();
  const spot = (n) => where(n).join(' ');
  for (const n of real) if (!spots.has(spot(n)) || (picked(n) && !picked(spots.get(spot(n))))) spots.set(spot(n), n);
  const shown = new Map(real.map((n) => [n.id, spots.get(spot(n)).id]));
  const links = new Map([...spots.values()].map((n) => [n.id, new Set()]));
  for (const n of real) for (const to of n.unlocks ?? []) if (shown.has(to)) links.get(shown.get(n.id)).add(shown.get(to));
  return {
    name,
    slot,
    nodes: await Promise.all([...spots.values()].map(async (n) => {
      const pick = picked(n), [x, y] = where(n);
      const choices = n.ranks[0].choice_of_tooltips;
      const chosen = choices && pick?.tip ? choices.filter((t) => t.talent?.id === pick.tip.talent?.id) : [];
      const tips = chosen.length ? [...chosen, ...choices.filter((t) => !chosen.includes(t))] : choices ?? [n.ranks.find((r) => r.tooltip).tooltip];
      return {
        id: n.id,
        x,
        y,
        type: choices ? 'choice' : n.node_type?.type === 'PASSIVE' ? 'passive' : 'active',
        rank: pick?.rank ?? 0,
        max: n === capstone ? CAPSTONE_POINTS : Math.max(n.ranks.length, pick?.rank ?? 0),
        to: [...links.get(n.id)],
        chosen: chosen.length > 0,
        about: await Promise.all(tips.map((t) => {
          const texts = choices ? [t.spell_tooltip.description] : n.ranks.map((r) => r.tooltip?.spell_tooltip.description ?? '');
          // The character's own numbers, where the armory gives them.
          const own = pick?.tip && (!choices || chosen.includes(t)) && pick.tip.spell_tooltip?.description;
          if (own) texts[choices ? 0 : pick.rank - 1] = pick.stages?.length > 1 ? pick.stages.join('\n') : own;
          return about(api, ns, t, texts);
        })),
      };
    })),
  };
}

// Specs go in the game's order, which is the order of their ids, except that a monk's Mistweaver (270) comes
// before Windwalker (269).
const inGame = ({ specialization: { id } }) => (id === 270 ? 268.5 : id);

async function modernBuilds(api, ns, specs, activeSpec) {
  const list = await index(api, ns);
  return Promise.all((specs.specializations ?? []).toSorted((a, b) => inGame(a) - inGame(b)).map(async ({ specialization, loadouts }) => {
    const build = loadouts?.find((l) => l.is_active) ?? loadouts?.[0];
    const where = list.find((t) => t.spec === specialization.id);
    const tree = build && where && await layout(api, ns, where);
    if (!tree) return null;
    const picks = new Map();
    for (const { id, rank, tooltip } of [build.selected_class_talents, build.selected_spec_talents, build.selected_hero_talents].flatMap((l) => l ?? [])) {
      const had = picks.get(id), text = tooltip?.spell_tooltip?.description;
      picks.set(id, { rank: rank + (had?.rank ?? 0), tip: had?.tip ?? tooltip, stages: [...(text ? [text] : []), ...(had?.stages ?? [])] }); // the last stage is listed first
    }
    const picked = (n) => picks.get(n.id);
    const heroes = new Set(tree.hero_talent_trees?.flatMap((h) => h.hero_talent_nodes.map((n) => n.id)));
    const classOwn = tree.class_talent_nodes.filter((n) => !heroes.has(n.id) && (n.unlocks?.length || n.locked_by?.length));
    const own = tree.spec_talent_nodes.filter((n) => !heroes.has(n.id));
    const last = own.reduce((low, n) => (n.raw_position_y > low.raw_position_y ? n : low), own[0]);
    const capstone = last && !last.unlocks?.length && !last.locked_by?.length ? last : null;
    const hero = tree.hero_talent_trees?.find((h) => h.id === build.selected_hero_talent_tree?.id);
    return {
      name: specialization.name,
      active: specialization.id === activeSpec,
      trees: (await Promise.all([
        drawTree(api, ns, 0, tree.playable_class.name, classOwn, picked),
        hero && drawTree(api, ns, 1, hero.name, hero.hero_talent_nodes, picked),
        drawTree(api, ns, 2, specialization.name, own, picked, capstone),
      ])).filter(Boolean),
    };
  }));
}

async function foreverBuilds(api, ns, specs) {
  const list = await index(api, ns);
  return Promise.all((specs.specialization_groups ?? []).map(async (group) => {
    const own = group.specializations ?? [];
    const tree = list.find((t) => t.spec === own[0]?.specialization.id)?.tree;
    if (!tree) return null; // no points spent
    const picks = new Map(own.flatMap((s) => s.talents ?? []).map((p) => [p.talent.id, { rank: p.talent_rank, tip: p }]));
    const trees = (await Promise.all(list.filter((t) => t.tree === tree).map(async (t, slot) => {
      const drawn = await drawTree(api, ns, slot, t.name, (await layout(api, ns, t)).spec_talent_nodes, (n) => picks.get(n.ranks[0].tooltip?.talent.id));
      return drawn && { ...drawn, points: drawn.nodes.reduce((sum, n) => sum + n.rank, 0) };
    }))).filter(Boolean);
    const main = trees.reduce((best, t) => (t.points > best.points ? t : best));
    return { name: `${main.name} ${trees.map((t) => t.points).join('/')}`, active: group.is_active, trees };
  }));
}

export async function startTalents(dir) {
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const last = await fetch(LAST_ICONS, { signal: AbortSignal.timeout(10_000) }).then((res) => (res.ok ? res.json() : null)).catch(() => null);
  if (last?.icons && Date.now() - last.made < KEEP_MS) known = last;
}

// For the next deploy.
export const keepIcons = (dir) => writeFile(new URL(ICONS, dir), JSON.stringify({ made: known.made, icons: used }));

// Writes the character's file and returns its address, or null without any talents. The name stays the
// same from one deploy to the next, so pages left open keep finding it.
export async function talentsFor(api, ns, c, specs, activeSpec, dir) {
  if (!specs) return null;
  const builds = (await (c.game === 'forever' ? foreverBuilds(api, ns, specs) : modernBuilds(api, ns, specs, activeSpec))).filter(Boolean);
  if (!builds.length) return null;
  const file = `${[c.game ?? 'modern', c.region, c.realm, c.name].filter(Boolean).join('-').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-')}.json`;
  await writeFile(new URL(encodeURIComponent(file), dir), JSON.stringify(builds));
  return `/talents/${encodeURIComponent(file)}`;
}
