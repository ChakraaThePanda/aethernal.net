// Prepares a character's Blizzard render for the WoW page: finds where the character stands in it, so
// the page can size and place every race the same way (a Tauren fills far more of its picture than a
// Gnome), and makes a much lighter copy to show. The picture itself is never cropped.
//
// Renders ("main-raw") are PNGs with a transparent background. The numbers are fractions of the image:
//   top, height  the character's top edge and height
//   centerX      middle of its upper body (top 30%), so a weapon held out to the side doesn't count

import sharp from 'sharp';

const SOLID = 24; // alpha above this counts as part of the character (skips faint glow and shadow)

async function figureBox(image) {
  const { data, info: { width: w, height: h, channels } } = await image.clone().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const rows = []; // per row with anything in it: [y, first solid x, last solid x]
  for (let y = 0; y < h; y++) {
    let first = -1, last = -1;
    for (let x = 0, i = y * w * channels + 3; x < w; x++, i += channels) {
      if (data[i] <= SOLID) continue;
      if (first < 0) first = x;
      last = x;
    }
    if (first >= 0) rows.push([y, first, last]);
  }
  if (!rows.length) return null;
  const top = rows[0][0], bottom = rows.at(-1)[0];
  const body = rows.filter(([y]) => y <= top + (bottom - top) * 0.3);
  const left = Math.min(...body.map((r) => r[1])), right = Math.max(...body.map((r) => r[2])) + 1;
  const share = (n) => Math.round(n * 10000) / 10000;
  return { top: share(top / h), height: share((bottom + 1 - top) / h), centerX: share((left + right) / 2 / w) };
}

// A character's picture keeps its address when it changes, and Battle.net's servers can go on handing out
// an old copy for hours. They ignore anything after a "?", so the file name is spelled differently each
// time (some letters as %-codes, which mean the same) to get the current one.
const fresh = (url) => url.replace(/[^/]+$/, (name) => name.replace(/\w/g, (ch) => (Math.random() < 0.5 ? ch : `%${ch.charCodeAt(0).toString(16)}`)));

// The current picture at an address, or null.
export async function download(url) {
  const get = (address) => fetch(address, { signal: AbortSignal.timeout(20_000) }); // a stalled download mustn't hang the deploy
  let res = await get(fresh(url)).catch(() => null);
  if (!res?.ok) res = await get(url);
  return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
}

// { figure, webp }, or null for anything that isn't a transparent render.
export async function prepareRender(url) {
  if (!url?.endsWith('.png')) return null;
  const picture = await download(url);
  if (!picture) return null;
  const image = sharp(picture);
  const figure = await figureBox(image);
  return figure && { figure, webp: await image.webp({ quality: 82, effort: 5 }).toBuffer() };
}
