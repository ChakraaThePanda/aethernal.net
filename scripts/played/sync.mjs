// Uploads the /played times saved by the AethernalPlayed addon to the repository's PLAYED_DATA
// Actions variable, where the deploy picks them up. Runs every few minutes from a hidden scheduled
// task (see install.ps1) and only uploads when something changed, so it makes no commits.
// Several PCs can upload: each merges its characters into what's there, the newest time winning.
//
//   node scripts/played/sync.mjs [--wow <game folder>] [--gh <path to gh.exe>]

import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const REPO = 'ChakraaThePanda/aethernal.net';
const VARIABLE = 'PLAYED_DATA';
// Game folders, and the section of the site their characters show in.
const FLAVORS = { _retail_: 'modern', _forever_: 'forever' };
const STATE_DIR = join(process.env.LOCALAPPDATA || '.', 'AethernalPlayed');
const LAST_FILE = join(STATE_DIR, 'last-upload.json');
const LOG_FILE = join(STATE_DIR, 'sync.log');

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const WOW_DIR = arg('--wow', 'D:\\Games\\World of Warcraft');
const gh = arg('--gh', 'gh');
const run = (args, input) => execFileSync(gh, args, { input, stdio: ['pipe', 'pipe', 'pipe'] }).toString();

// Newest entry per character (by game and in-game id).
function newest(entries) {
  const byKey = new Map();
  for (const e of entries) {
    const key = `${e.game}:${e.guid}`;
    if ((byKey.get(key)?.updated ?? 0) < e.updated) byKey.set(key, e);
  }
  return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name) || a.guid.localeCompare(b.guid));
}

// What's uploaded now, from every PC. Only a missing variable counts as empty: on any other error
// (offline, signed out) nothing is uploaded, so other PCs' characters are never dropped.
function uploaded() {
  try { return JSON.parse(run(['variable', 'get', VARIABLE, '--repo', REPO])); }
  catch (err) {
    if (/not found/i.test(err.stderr?.toString() ?? '')) return [];
    throw err;
  }
}

async function log(message) {
  const line = `${new Date().toISOString()} ${message}\n`;
  process.stdout.write(line);
  // Keep the log short: the last 200 lines.
  const old = await readFile(LOG_FILE, 'utf8').catch(() => '');
  await writeFile(LOG_FILE, (old + line).split('\n').slice(-201).join('\n'));
}

// The game writes saved variables in a fixed format:  ["key"] = { ["field"] = value, ... },
function parseSaved(lua) {
  const entries = [];
  for (const [, guid, body] of lua.matchAll(/\["([^"]+)"\]\s*=\s*\{([^{}]*)\}/g)) {
    const e = { guid };
    for (const [, key, value] of body.matchAll(/\["(\w+)"\]\s*=\s*("(?:[^"\\]|\\.)*"|-?[\d.]+)/g)) {
      e[key] = value.startsWith('"') ? JSON.parse(value) : Number(value);
    }
    if (e.name && e.played >= 0) entries.push(e);
  }
  return entries;
}

async function collect() {
  const entries = [];
  for (const [folder, game] of Object.entries(FLAVORS)) {
    const accounts = join(WOW_DIR, folder, 'WTF', 'Account');
    for (const account of await readdir(accounts).catch(() => [])) {
      const file = join(accounts, account, 'SavedVariables', 'AethernalPlayed.lua');
      const lua = await readFile(file, 'utf8').catch(() => null);
      if (!lua) continue;
      for (const e of parseSaved(lua)) entries.push({ game, guid: e.guid, name: e.name, played: e.played, updated: e.updated });
    }
  }
  // The same character can show up under more than one account folder.
  return newest(entries);
}

await mkdir(STATE_DIR, { recursive: true });
try {
  // Nothing new on this PC since the last upload: done, without asking GitHub.
  const local = await collect();
  const localJson = JSON.stringify(local);
  const last = await readFile(LAST_FILE, 'utf8').catch(() => null);
  if (!local.length || localJson === last) process.exit(0);
  const before = uploaded();
  const merged = newest([...before, ...local]);
  if (JSON.stringify(merged) !== JSON.stringify(newest(before))) {
    run(['variable', 'set', VARIABLE, '--repo', REPO], JSON.stringify(merged));
    await log(`Uploaded played time for ${merged.length} character(s).`);
  }
  await writeFile(LAST_FILE, localJson);
} catch (err) {
  await log(`Failed: ${err.stderr?.toString().trim() || err.message}`);
  process.exitCode = 1;
}
