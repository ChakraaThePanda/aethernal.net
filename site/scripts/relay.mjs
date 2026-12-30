// /played times, and money and profession cooldowns for players who share them, sent from players'
// PCs by the Aethernal.net Relay installer (relay-installer/).
//
// Each PC posts its times to a public ntfy.sh topic, signed with that PC's own key. The topic keeps
// messages for about 12 hours, so every deploy starts from the times the live site already shows
// (its relay.json), adds the uploads that arrived since, and writes relay.json for this deploy.
// An upload only counts when its key is listed in characters.ts (relayKeys), and the deploy only
// shows it on that owner's characters. Removing a key also drops the times it sent.

import { createPublicKey, verify } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

// The same topic as relay-installer/files/sync.ps1, plus the one PCs that haven't updated still use.
const TOPICS = 'aethernal-relay-f2a58ba9e3,aethernal-played-f2a58ba9e3';
// relay.json was called played.json before the rename, which the first deploy after it starts from.
const SITE_FILES = ['https://aethernal.net/relay.json', 'https://aethernal.net/played.json'];
const GAMES = ['modern', 'forever'];

// Times from the last deploy. Only a missing file (the first deploy) counts as none: if the site
// can't be read, the deploy stops rather than publish a list without them.
async function previousTimes() {
  for (const file of SITE_FILES) {
    const res = await fetch(`${file}?t=${Date.now()}`); // past the site's cache
    if (res.status === 404) continue;
    if (!res.ok) throw new Error(`Could not read the current played times (${res.status}).`);
    return res.json();
  }
  return [];
}

// The topic's messages from the last 12 hours, all of them: anyone can post there, so a cap would
// let junk push real uploads out. If ntfy is down, the times so far are kept.
async function recentUploads() {
  try {
    const res = await fetch(`https://ntfy.sh/${TOPICS}/json?poll=1&since=12h`);
    if (!res.ok) throw new Error(`${res.status}`);
    const lines = (await res.text()).split('\n').filter(Boolean).map((l) => JSON.parse(l));
    return lines.filter((m) => m.event === 'message').map((m) => m.message);
  } catch (err) {
    console.warn(`  relay: could not read new uploads (${err.message}), keeping the last times.`);
    return [];
  }
}

// Profession cooldowns from the Profession Cooldowns addon, sent as one line:
// "s17187~1797819220~Transmute: Arcanite;i15846~...", spell (s) or item (i) and its ID, the time it
// is (or was) ready, and its name. null when the player doesn't share them; entries that don't read
// cleanly are left out.
function readCooldowns(text) {
  if (typeof text !== 'string') return null;
  return text.split(';').slice(0, 40).flatMap((part) => {
    const m = /^([si])(\d{1,9})~(\d{1,10})~([^<>]{1,60})$/.exec(part);
    return m ? [{ kind: m[1] === 'i' ? 'item' : 'spell', id: Number(m[2]), ready: Number(m[3]), name: m[4] }] : [];
  });
}

// The characters a message carries, or null if it isn't a validly signed upload from a listed key.
// The key is the raw P-256 point (x then y) and the signature is r then s, as Windows makes them.
function readUpload(message, owners, now = Date.now() / 1000) {
  try {
    const { key, sig, data } = JSON.parse(message);
    if (!owners.has(key)) return null;
    const point = Buffer.from(key, 'base64');
    const jwk = { kty: 'EC', crv: 'P-256', x: point.subarray(0, 32).toString('base64url'), y: point.subarray(32).toString('base64url') };
    const publicKey = createPublicKey({ key: jwk, format: 'jwk' });
    if (!verify('sha256', Buffer.from(data), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64'))) return null;
    // Time played, money and cooldowns are null when the player doesn't share them (older uploads
    // have no money or cooldowns).
    const shared = (n) => n == null || (Number.isInteger(n) && n >= 0);
    return JSON.parse(data).chars
      .filter(([game, guid, played, updated, money]) => GAMES.includes(game) && /^Player-\d+-[0-9A-F]+$/.test(guid)
        && shared(played) && shared(money) && Number.isInteger(updated) && updated <= now + 86400)
      .map(([game, guid, played, updated, money, cooldowns]) => ({
        game, guid, played: played ?? null, money: money ?? null, cooldowns: readCooldowns(cooldowns), updated, key,
      }));
  } catch {
    return null;
  }
}

// Newest time per owner and character from listed keys, each tagged with its key's owner. Kept per
// owner so one person's uploads can never replace another's for the same character.
function mergeTimes(previous, messages, keys) {
  const owners = new Map(keys.map((k) => [k.key, k.owner]));
  const newest = new Map();
  const add = (e) => {
    const id = `${owners.get(e.key)}:${e.game}:${e.guid}`;
    if (owners.has(e.key) && (newest.get(id)?.updated ?? -1) < e.updated) newest.set(id, e);
  };
  previous.forEach(add);
  let accepted = 0;
  for (const message of messages) {
    const chars = readUpload(message, owners);
    if (chars) { accepted++; chars.forEach(add); }
  }
  const times = [...newest.values()].sort((a, b) => a.game.localeCompare(b.game) || a.guid.localeCompare(b.guid));
  return { times, owned: times.map((e) => ({ ...e, owner: owners.get(e.key) })), accepted, ignored: messages.length - accepted };
}

// Reads, merges and writes relay.json for the build; returns the times with their owners.
export async function loadRelay(keys, outFile) {
  const { times, owned, accepted, ignored } = mergeTimes(await previousTimes(), await recentUploads(), keys);
  await writeFile(outFile, JSON.stringify(times));
  console.log(`Played times: ${times.length} character(s); ${accepted} upload(s) accepted, ${ignored} ignored.`);
  return owned;
}
