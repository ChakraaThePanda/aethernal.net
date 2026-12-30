// Reads what players' PCs send (relay-installer/files/sync.ps1).

const GAMES = ['modern', 'forever'];
const bytes = (base64) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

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
// `owners` maps each listed key to its owner. The key is the raw P-256 point (x then y) and the
// signature is r then s, as Windows makes them.
export async function readUpload(message, owners, now = Date.now() / 1000) {
  try {
    const { key, sig, data } = JSON.parse(message);
    if (!owners.has(key)) return null;
    const publicKey = await crypto.subtle.importKey('raw', new Uint8Array([4, ...bytes(key)]), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    if (!await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, publicKey, bytes(sig), new TextEncoder().encode(data))) return null;
    // Time played, money and cooldowns are null when the player doesn't share them.
    const shared = (n) => n === null || (Number.isInteger(n) && n >= 0);
    return JSON.parse(data).chars
      .filter(([game, guid, played, updated, money]) => GAMES.includes(game) && /^Player-\d+-[0-9A-F]+$/.test(guid)
        && shared(played) && shared(money) && Number.isInteger(updated) && updated <= now + 86400)
      .map(([game, guid, played, updated, money, cooldowns]) => ({
        game, guid, played, money, cooldowns: readCooldowns(cooldowns), updated, key,
      }));
  } catch {
    return null;
  }
}
