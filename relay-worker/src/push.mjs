// Web Push: encrypts a message for one browser (RFC 8291) and signs the request with our key
// (VAPID, RFC 8292).

const text = new TextEncoder();
export const decode = (s) => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
export const encode = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const join = (...parts) => new Uint8Array(parts.flatMap((p) => [...p]));

async function hkdf(salt, secret, info, length) {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

// `own` and `salt` are new for every message; only a test passes its own.
export async function encrypt(message, { p256dh, auth }, own, salt = crypto.getRandomValues(new Uint8Array(16))) {
  const curve = { name: 'ECDH', namedCurve: 'P-256' };
  own ??= await crypto.subtle.generateKey(curve, true, ['deriveBits']);
  const theirs = decode(p256dh);
  const ours = new Uint8Array(await crypto.subtle.exportKey('raw', own.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, curve, false, []) }, own.privateKey, 256));
  const secret = await hkdf(decode(auth), shared, join(text.encode('WebPush: info\0'), theirs, ours), 32);
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, secret, text.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await hkdf(salt, secret, text.encode('Content-Encoding: nonce\0'), 12);
  const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(text.encode(message), [2]));
  // Salt, record size (4096), then our public key and its length.
  return join(salt, [0, 0, 16, 0, ours.length], ours, new Uint8Array(body));
}

// The Authorization header for one push service. `jwk` is the private key as JSON.
export async function vapid(origin, jwk, contact, now = Date.now() / 1000) {
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const part = (o) => encode(text.encode(JSON.stringify(o)));
  const claims = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: origin, exp: Math.floor(now) + 12 * 3600, sub: contact })}`;
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, text.encode(claims));
  return `vapid t=${claims}.${encode(sig)}, k=${encode(join([4], decode(jwk.x), decode(jwk.y)))}`;
}
