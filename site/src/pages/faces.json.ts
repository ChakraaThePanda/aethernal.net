import { loadModern } from '../lib/modern';
import { classIconUrl } from '../lib/wow';

// The picture for each character's notifications (public/sw.js), by game and in-game ID: their portrait,
// or their class icon if they have none.
export const GET = () => {
  const chars = (loadModern()?.characters ?? []).filter((c) => !c.error && c.relay?.guid);
  const faces = Object.fromEntries(chars.map((c) => [`${c.game} ${c.relay.guid}`, c.avatar ?? classIconUrl(c.className)]));
  return new Response(JSON.stringify(faces), { headers: { 'Content-Type': 'application/json' } });
};
