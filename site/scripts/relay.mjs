// /played times, and money and profession cooldowns for players who share them, sent from players'
// PCs by the Aethernal.net Relay installer (relay-installer/) to the Relay service on Cloudflare
// (relay-worker/).
//
// Every deploy starts from what the live site already shows (its relay.json), adds what the service
// has, and writes relay.json for this deploy, so the site keeps its details if the service is down.
// Only what was sent with a key listed in characters.ts (relayKeys) counts, and the deploy only shows
// it on that owner's characters. Removing a key also drops what it sent.

import { writeFile } from 'node:fs/promises';

const SITE_FILE = 'https://aethernal.net/relay.json';
const SERVICE = 'https://aethernal-relay.chakraa.workers.dev/relay.json';

// What the last deploy had. Only a missing file (the first deploy) counts as none: if the site can't
// be read, the deploy stops rather than publish a list without it.
async function previousEntries() {
  const res = await fetch(`${SITE_FILE}?t=${Date.now()}`); // past the site's cache
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`Could not read the site's current relay.json (${res.status}).`);
  return res.json();
}

async function serviceEntries() {
  try {
    const res = await fetch(SERVICE, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`${res.status}`);
    return await res.json();
  } catch (err) {
    console.warn(`  relay: could not reach the Relay service (${err.message}), keeping the last details.`);
    return [];
  }
}

// Reads both, writes relay.json for the build, and returns the newest entry per owner and character,
// each with its key's owner. Kept per owner so one person's uploads can never replace another's for
// the same character.
export async function loadRelay(keys, outFile) {
  const owners = new Map(keys.map((k) => [k.key, k.owner]));
  const newest = new Map();
  for (const entry of [...await previousEntries(), ...await serviceEntries()]) {
    const e = { ...entry, owner: owners.get(entry.key) };
    const id = `${e.owner}:${e.game}:${e.guid}`;
    if (e.owner && (newest.get(id)?.updated ?? -1) < e.updated) newest.set(id, e);
  }
  const entries = [...newest.values()].sort((a, b) => a.game.localeCompare(b.game) || a.guid.localeCompare(b.guid));
  await writeFile(outFile, JSON.stringify(entries));
  console.log(`Relay: ${entries.length} character(s).`);
  return entries;
}
