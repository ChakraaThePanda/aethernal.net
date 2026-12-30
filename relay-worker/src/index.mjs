// The Relay service on Cloudflare. It keeps what players' PCs send (relay-installer/) for the site to
// read, and every minute sends an alert for each cooldown that became ready to the browsers that have
// its speech bubble on.
//
//   POST /upload      a signed upload from a player's PC
//   GET  /relay.json  everything shared, which the site keeps a copy of
//   POST /alerts      a browser's full list of bubbles (an empty one forgets the browser)

import { readUpload } from './upload.mjs';
import { encrypt, vapid } from './push.mjs';

const MAX_UPLOAD = 256 * 1024, MAX_LIST = 64 * 1024; // characters in a request
const MAX_ALERTS = 100; // per browser
const MAX_BROWSERS = 1000; // anyone can sign up, so junk can't fill the database
const PER_RUN = 10; // alerts sent per minute: encrypting more could pass the free plan's time limit
const FORGET = 60 * 86400; // seconds without a visit or a delivered alert before a browser is dropped
const GIVE_UP = 30; // tries (minutes) before an alert that can't be delivered is dropped
// Timers are measured again each time the game is on, which can move them by a second or so. Only a
// ready time this much later is a new cooldown.
const DRIFT = 60;
// The services browsers get their notifications from. Nothing is ever sent anywhere else.
const PUSH_HOSTS = /^(fcm\.googleapis\.com|([\w-]+\.)*(push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com))$/;

const reply = (status, body = null) => new Response(body, { status });

const seconds = () => Math.floor(Date.now() / 1000);

// The keys allowed to send, and whose they are: the site's own list, up to a few minutes old unless `fresh`.
async function loadOwners(env, fresh = false) {
  const res = await fetch(`${env.SITE}/relay-keys.json${fresh ? `?t=${Date.now()}` : ''}`, { cf: fresh ? { cacheTtl: 0 } : { cacheTtl: 300, cacheEverything: true }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Could not read the keys (${res.status})`);
  return new Map((await res.json()).map((k) => [k.key, k.owner]));
}

// Saves characters, unless what's there is newer. The same again still counts: it can come with a new key.
const save = (env, entries, owners) => env.DB.prepare(`
  INSERT INTO chars (owner, game, guid, key, updated, entry)
  SELECT value->>'owner', value->>'game', value->>'guid', value->>'key', value->>'updated', value FROM json_each(?) WHERE true
  ON CONFLICT DO UPDATE SET key = excluded.key, updated = excluded.updated, entry = excluded.entry WHERE excluded.updated >= chars.updated`)
  .bind(JSON.stringify(entries.map((e) => ({ ...e, owner: owners.get(e.key) })))).run();

async function upload(request, env) {
  const message = await request.text();
  if (message.length > MAX_UPLOAD) return reply(413);
  const owners = await loadOwners(env);
  const chars = await readUpload(message, owners);
  if (!chars) return reply(403, 'Not signed by a listed key.');
  await save(env, chars, owners);
  return reply(204);
}

async function list(env) {
  const { results } = await env.DB.prepare('SELECT entry FROM chars').all();
  return Response.json(results.map((r) => JSON.parse(r.entry)), { headers: { 'Cache-Control': 'no-store' } });
}

const string = (s, max) => typeof s === 'string' && s.length > 0 && s.length <= max;
function readAlerts(body) {
  try {
    const { sub, alerts } = JSON.parse(body);
    const { protocol, hostname, port } = new URL(sub.endpoint);
    const fine = protocol === 'https:' && !port && PUSH_HOSTS.test(hostname) && sub.endpoint.length <= 2000
      && /^[\w-]{87}$/.test(sub.keys.p256dh) && /^[\w-]{22}$/.test(sub.keys.auth)
      && alerts.length <= MAX_ALERTS && alerts.every((a) => string(a.owner, 40) && string(a.game, 20) && string(a.guid, 60)
        && ['spell', 'item'].includes(a.kind) && Number.isInteger(a.id) && string(a.name, 60) && string(a.url, 200) && a.url.startsWith('/wow/'));
    return fine ? { sub, alerts } : null;
  } catch {
    return null;
  }
}

async function setAlerts(request, env) {
  const body = await request.text();
  const read = body.length <= MAX_LIST && readAlerts(body);
  if (!read) return reply(400);
  const { sub: { endpoint, keys }, alerts } = read;
  if (!alerts.length) { await forget(env, [endpoint]); return reply(204); }
  const known = await env.DB.prepare('SELECT (SELECT count(*) FROM subs) AS total, EXISTS (SELECT 1 FROM subs WHERE endpoint = ?) AS known').bind(endpoint).first();
  if (!known.known) {
    if (known.total >= MAX_BROWSERS) return reply(503);
    if (!(await env.SIGNUPS.limit({ key: request.headers.get('CF-Connecting-IP') ?? '' })).success) return reply(429);
  }
  const json = JSON.stringify(alerts);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO subs VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, seen = excluded.seen').bind(endpoint, keys.p256dh, keys.auth, seconds()),
    env.DB.prepare(`DELETE FROM alerts WHERE endpoint = ? AND (owner, game, guid, kind, cd) NOT IN
      (SELECT value->>'owner', value->>'game', value->>'guid', value->>'kind', value->>'id' FROM json_each(?))`).bind(endpoint, json),
    // Something ready already isn't announced: only what gets ready from now on.
    env.DB.prepare(`INSERT INTO alerts (endpoint, owner, game, guid, kind, cd, name, url, told)
      SELECT ?1, value->>'owner', value->>'game', value->>'guid', value->>'kind', value->>'id', value->>'name', value->>'url', ?3 FROM json_each(?2) WHERE true
      ON CONFLICT DO UPDATE SET name = excluded.name, url = excluded.url`).bind(endpoint, json, seconds() - DRIFT),
  ]);
  return reply(204);
}

// Notes what each browser was told and how many tries that took.
const note = (env, alerts) => env.DB.prepare(`
  UPDATE alerts SET told = j.value->>'told', tries = j.value->>'tries' FROM json_each(?) j
  WHERE endpoint = j.value->>'endpoint' AND owner = j.value->>'owner' AND game = j.value->>'game'
    AND guid = j.value->>'guid' AND kind = j.value->>'kind' AND cd = j.value->>'cd'`).bind(JSON.stringify(alerts)).run();

const forget = (env, endpoints) => env.DB.batch(['subs', 'alerts'].map((table) =>
  env.DB.prepare(`DELETE FROM ${table} WHERE endpoint IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(endpoints))));

async function sendAlerts(env) {
  const { results: due } = await env.DB.prepare(`
    SELECT a.*, s.p256dh, s.auth, c.value->>'ready' AS ready, c.value->>'name' AS cooldown
    FROM alerts a JOIN subs s USING (endpoint) JOIN chars USING (owner, game, guid), json_each(chars.entry, '$.cooldowns') c
    WHERE c.value->>'kind' = a.kind AND c.value->>'id' = a.cd AND c.value->>'ready' <= ?1 AND c.value->>'ready' > a.told + ?2
    ORDER BY a.tries LIMIT ?3`).bind(seconds(), DRIFT, PER_RUN).all();
  if (!due.length) return;
  // Counted as told before they go out, so a run that's cut short can never send them again every minute.
  await note(env, due.map((a) => ({ ...a, told: a.ready, tries: 0 })));

  const jwk = JSON.parse(env.VAPID_PRIVATE);
  const signed = new Map(); // one signature per push service
  const send = async (a) => {
    try {
      const { origin } = new URL(a.endpoint);
      if (!signed.has(origin)) signed.set(origin, vapid(origin, jwk, env.SITE));
      const message = { title: `${a.cooldown} Is Ready`, body: a.name, url: a.url, tag: `${a.game} ${a.guid} ${a.kind} ${a.cd}` };
      const res = await fetch(a.endpoint, {
        method: 'POST',
        headers: { Authorization: await signed.get(origin), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high' },
        body: await encrypt(JSON.stringify(message), a),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) console.warn(`Alert refused by ${origin}: ${res.status} ${(await res.text()).slice(0, 200)}`);
      return res.status;
    } catch (err) {
      console.warn(`Alert not sent: ${err.message}`);
      return 0;
    }
  };
  const sent = await Promise.all(due.map(async (a) => ({ ...a, status: await send(a) })));

  // Gone for good: notifications were turned off, or the browser removed.
  const ok = (a) => a.status >= 200 && a.status < 300;
  const gone = new Set(sent.filter((a) => a.status === 404 || a.status === 410).map((a) => a.endpoint));
  const delivered = sent.filter(ok).map((a) => a.endpoint);
  const retry = sent.filter((a) => !gone.has(a.endpoint) && !ok(a) && a.tries + 1 < GIVE_UP);
  if (gone.size) await forget(env, [...gone]);
  if (delivered.length) await env.DB.prepare('UPDATE subs SET seen = ? WHERE endpoint IN (SELECT value FROM json_each(?))').bind(seconds(), JSON.stringify(delivered)).run();
  if (retry.length) await note(env, retry.map((a) => ({ ...a, tries: a.tries + 1 })));
}

// Every hour: drops what was sent with a key that's no longer listed, and browsers not heard from in a while.
async function cleanUp(env) {
  const owners = await loadOwners(env, true);
  if (owners.size) await env.DB.prepare('DELETE FROM chars WHERE key NOT IN (SELECT value FROM json_each(?))').bind(JSON.stringify([...owners.keys()])).run();
  const { results } = await env.DB.prepare('SELECT endpoint FROM subs WHERE seen < ?').bind(seconds() - FORGET).all();
  if (results.length) await forget(env, results.map((r) => r.endpoint));
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    const route = `${request.method} ${pathname}`;
    if (route === 'POST /upload') return upload(request, env);
    let res;
    if (request.method === 'OPTIONS') res = new Response(null, { status: 204, headers: { 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' } });
    else if (route === 'GET /relay.json') res = await list(env);
    else if (route === 'POST /alerts') res = request.headers.get('Origin') === (env.ORIGIN ?? env.SITE) ? await setAlerts(request, env) : reply(403);
    else return reply(404);
    res.headers.set('Access-Control-Allow-Origin', env.ORIGIN ?? env.SITE);
    return res;
  },
  async scheduled(event, env) {
    await sendAlerts(env);
    if (new Date(event.scheduledTime).getUTCMinutes() === 0) await cleanUp(env);
  },
};
