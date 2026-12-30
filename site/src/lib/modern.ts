import { existsSync, readFileSync } from 'node:fs';
import { GAME_LABELS } from '../data/characters';
import { keyedGroups, lastPlayed, nameSlug } from './wow';

// Written by scripts/fetch-modern.mjs during the deploy workflow; missing when running locally
// without Battle.net credentials. Resolved from the project root because import.meta.url points
// into the build output once Astro bundles a page.
const MODERN_FILE = `${process.cwd()}/src/data/generated/modern.json`;

export function loadModern(): { characters: any[] } | null {
  return existsSync(MODERN_FILE) ? JSON.parse(readFileSync(MODERN_FILE, 'utf8')) : null;
}

// Every place on the WoW page with a link of its own: each game, each person in it, and each of their
// characters. `path` is the link without /wow/ (the same as placeUrl makes), e.g. "forever/will/selven-iam".
// `c` is who it shows (a person's link: the one they played last) and `card` the path of that character's picture.
// Someone Battle.net didn't return this time keeps their page, without those, so links to them still work.
export function places(): { path: string; c?: any; card?: string }[] {
  const listed = loadModern()?.characters ?? [];
  const all = listed.filter((c) => !c.error);
  const found = [GAME_LABELS.forever, GAME_LABELS.modern].flatMap((game) => {
    const root = game.toLowerCase();
    const roster = all.filter((c) => (c.game === 'forever') === (game === GAME_LABELS.forever));
    return [{ path: root }, ...keyedGroups(roster).flatMap(({ owner, chars }) => {
      const person = `${root}/${owner.toLowerCase()}`;
      const own = chars.map((c) => ({ path: `${person}/${c.key}`, c, card: `${person}/${c.key}` }));
      return [{ ...own[chars.indexOf(lastPlayed(chars))], path: person }, ...own];
    })];
  });
  const missing = listed.filter((c) => c.error).flatMap((c) => {
    const person = `${(c.game === 'forever' ? GAME_LABELS.forever : GAME_LABELS.modern).toLowerCase()}/${c.owner.toLowerCase()}`;
    return [{ path: person }, { path: `${person}/${nameSlug(c.name)}` }];
  });
  // The last one for a path wins, so a missing character never takes the place of one that's there.
  return [...new Map([...missing, ...found].map((p) => [p.path, p])).values()];
}
