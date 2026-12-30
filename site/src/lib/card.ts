// The picture shown when a character's link is shared: their portrait and the numbers from the top of
// their page, drawn as a 1200x630 JPEG at build time. Every refresh of the site redraws them.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import sharp from 'sharp';
import { GAME_LABELS } from '../data/characters';
import { cardDate, classColor, classIconUrl, moneyParts, playedAt, playedLabel, raceLabel, rulesetLabel } from './wow';

// From the project root, like in modern.ts.
const ASSETS = `${process.cwd()}/src/assets/card`;
const font = {
  loadSystemFonts: false, defaultFontFamily: 'Inter',
  fontFiles: ['Cinzel-700', 'Inter-400', 'Inter-600', 'Inter-700'].map((f) => `${ASSETS}/${f}.ttf`),
};
const TEXT = '#dbe9f5', MUTED = '#8aa0b5';
const LEFT = 60, RIGHT = 1140;

const png = async (image: Buffer, size: number) =>
  `data:image/png;base64,${(await sharp(image).resize(size, size, { fit: 'cover' }).png().toBuffer()).toString('base64')}`;
const coin = Object.fromEntries(['gold', 'silver', 'copper'].map((c) => [c, `data:image/gif;base64,${readFileSync(`${ASSETS}/${c}.gif`).toString('base64')}`]));
const logo = png(readFileSync(`${process.cwd()}/public/images/logo.webp`), 40);

// Portraits are asked for once each. One that can't be had is left out rather than stopping the build.
const pictures = new Map<string, Promise<string | null>>();
const picture = (url: string) => {
  if (!pictures.has(url)) pictures.set(url, (async () => {
    try {
      if (url.startsWith('/')) return await png(readFileSync(`${process.cwd()}/public${url}`), 250); // our own copy
      const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
      return res.ok ? await png(Buffer.from(await res.arrayBuffer()), 250) : null;
    } catch { return null; }
  })());
  return pictures.get(url)!;
};

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
type Style = { size: number; weight?: number; family?: string; fill?: string };
type Run = [text: string, fill?: string];
const text = (x: number, y: number, runs: Run[], { size, weight = 400, family = 'Inter', fill = TEXT }: Style) =>
  `<text x="${x}" y="${y}" font-family="${family}" font-size="${size}" font-weight="${weight}" fill="${fill}">${runs.map(([t, f]) => `<tspan${f ? ` fill="${f}"` : ''}>${esc(t)}</tspan>`).join('')}</text>`;
const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">${body}</svg>`;
const widthOf = (runs: Run[], style: Style) => {
  const box = new Resvg(svg(text(0, 100, runs, style)), { font }).getBBox();
  return box ? box.x + box.width : 0; // letters start slightly to the right of where they're placed
};
// Text too wide for its spot gets smaller instead of being cut off.
const fit = (runs: Run[], style: Style, room: number): Style => ({ ...style, size: Math.min(style.size, Math.floor(style.size * room / (widthOf(runs, style) || 1))) });

async function draw(c: any) {
  const color = classColor(c.className).startsWith('#') ? classColor(c.className) : TEXT;
  const portrait = (c.avatar && await picture(c.avatar)) || await picture(classIconUrl(c.className));

  // Beside the portrait: where they play, their name, what they are and their guild.
  const x = 350, room = RIGHT - x;
  const lines: string[] = [];
  let y = 62;
  const line = (runs: Run[], style: Style, gap: number, ascent = 0.96, height = 1.2) => {
    const s = fit(runs, style, room);
    lines.push(text(x, y + gap + s.size * ascent, runs, s));
    y += gap + s.size * height;
  };
  const forever = c.game === 'forever';
  line([[[GAME_LABELS[forever ? 'forever' : 'modern'], forever ? rulesetLabel(c.ruleset) : c.realm].filter(Boolean).join(' · ')]], { size: 30, weight: 600, fill: MUTED }, 0);
  line([[c.name]], { size: 88, weight: 700, family: 'Cinzel', fill: color }, 4, 0.88, 1.15);
  line([[`Level ${c.level} ${raceLabel(c.race)} `], [[c.spec, c.className].filter(Boolean).join(' '), color]], { size: 38 }, 10);
  if (c.guild) line([[`<${c.guild}>`]], { size: 32, fill: MUTED }, 8);

  // Along the bottom. The date, not "Today": the picture stays in the chat after that.
  type Part = { text: string; icon?: string };
  const { money, seconds } = c.relay ?? {};
  const facts: [string, Part[]][] = [];
  if (playedAt(c)) facts.push(['Last Seen', [{ text: cardDate(playedAt(c)) }]]);
  if (money != null) facts.push(['Gold', moneyParts(money).slice(0, money >= 1e7 ? 1 : 3).map((p) => ({ text: p.text, icon: coin[p.coin] }))]);
  if (seconds != null) facts.push(['Played', [{ text: playedLabel(seconds) }]]);
  const value: Style = { size: 48, weight: 700 }, label: Style = { size: 30, fill: MUTED }, COIN = 30;
  const drawn = facts.map(([name, parts]) => {
    let w = 0;
    const at = parts.map((p) => {
      const start = w, end = start + widthOf([[p.text]], value);
      w = end + (p.icon ? 8 + COIN + 14 : 0);
      return { ...p, start, end };
    });
    if (parts.at(-1)?.icon) w -= 14;
    return { name, at, width: Math.max(w, widthOf([[name]], label)) };
  });
  const gap = (RIGHT - LEFT - drawn.reduce((sum, f) => sum + f.width, 0)) / Math.max(1, drawn.length - 1);
  let fx = LEFT;
  const row = drawn.map((f) => {
    const out = text(fx, 431, [[f.name]], label) + f.at.map((p) => text(fx + p.start, 488, [[p.text]], value)
      + (p.icon ? `<image x="${fx + p.end + 8}" y="${488 - COIN - 2}" width="${COIN}" height="${COIN}" href="${p.icon}"/>` : '')).join('');
    fx += f.width + gap;
    return out;
  }).join('');

  return svg(`<defs>
    <radialGradient id="bg" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="translate(900 0) scale(1273 891)"><stop stop-color="#12303a"/><stop offset=".7" stop-color="#040b0d"/></radialGradient>
    <radialGradient id="glow"><stop stop-color="${color}" stop-opacity=".22"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>
    <clipPath id="round"><rect x="${LEFT}" y="62" width="250" height="250" rx="18"/></clipPath></defs>
    <rect width="1200" height="630" fill="url(#bg)"/><ellipse cx="250" cy="150" rx="450" ry="350" fill="url(#glow)"/><rect width="10" height="630" fill="${color}"/>
    ${portrait ? `<image x="${LEFT}" y="62" width="250" height="250" clip-path="url(#round)" href="${portrait}"/>` : ''}<rect x="${LEFT + 2}" y="64" width="246" height="246" rx="16" fill="none" stroke="${color}" stroke-width="4"/>
    ${lines.join('')}<rect x="${LEFT}" y="370" width="${RIGHT - LEFT}" height="2" fill="#22434f"/>${row}
    <image x="${LEFT}" y="552" width="40" height="40" href="${await logo}"/>${text(LEFT + 54, 582, [['Aethernal.net']], { size: 28, weight: 700, family: 'Cinzel' })}`);
}

// Drawn once per character: their page, their person's page and the picture itself all need it.
const drawings = new Map<string, Promise<string>>();
const cardSvg = (c: any) => {
  const id = JSON.stringify(c);
  if (!drawings.has(id)) drawings.set(id, draw(c));
  return drawings.get(id)!;
};

export const cardJpeg = async (c: any) =>
  sharp(new Resvg(await cardSvg(c), { font }).render().asPng()).jpeg({ quality: 90, chromaSubsampling: '4:4:4' }).toBuffer();
// Changes whenever the picture does, so apps that remember pictures fetch the new one. The file keeps its
// name, so links shared before still find it.
export const cardUrl = async (path: string, c: any) =>
  `/cards/${path.split('/').map(encodeURIComponent).join('/')}.jpg?v=${createHash('sha256').update(await cardSvg(c)).digest('hex').slice(0, 10)}`;
