// The speech bubbles next to cooldowns: which ones are on in this browser, and signing it up for their
// notifications with the Relay service (relay-worker/), which sends them.

export const RELAY = import.meta.env.PUBLIC_RELAY_URL ?? 'https://aethernal-relay.chakraa.workers.dev';
const PUBLIC_KEY = 'BFr6SrOlKOci_puCriw6Ybr2x260FxaeRKltP08zNHO_ZwWLf5dsAKbB_9P8YZPQBMHAAYQH_1np5Wwq3D4o5aU'; // the other half is the service's VAPID_PRIVATE secret
const STORE = 'wow-alerts';
const MAX = 100; // the most the service takes

export interface Alert { owner: string; game: string; guid: string; kind: string; id: number; name: string; url: string }
export const alertKey = (a: Omit<Alert, 'name' | 'url'>) => [a.owner, a.game, a.guid, a.kind, a.id].join('|');

// `sent` is the address this browser's notifications went to when the service last heard from it, at `at`.
interface Saved { alerts: Alert[]; sent?: string; at?: number }
const RENEW = 7 * 86400_000; // the service forgets browsers it hasn't heard from in a while
const load = (): Saved => { try { return JSON.parse(localStorage.getItem(STORE) ?? 'null') ?? { alerts: [] }; } catch { return { alerts: [] }; } };
const save = (s: Saved) => { try { localStorage.setItem(STORE, JSON.stringify(s)); } catch { throw new Error("This browser isn't letting the site save your choice."); } };

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const alertsOn = () => new Set(supported() && Notification.permission === 'granted' ? load().alerts.map(alertKey) : []);

async function send(alerts: Alert[]) {
  await navigator.serviceWorker.register('/sw.js');
  const { pushManager } = await navigator.serviceWorker.ready;
  const sub = await pushManager.getSubscription() ?? await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: PUBLIC_KEY });
  const res = await fetch(`${RELAY}/alerts`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sub, alerts }) });
  if (!res.ok) throw new Error(String(res.status));
  save({ alerts, sent: sub.endpoint, at: Date.now() });
}

// One change at a time, so quick clicks can't overtake each other.
let last: Promise<unknown> = Promise.resolve();
const queue = (change: () => Promise<void>) => { const next = last.then(change); last = next.catch(() => {}); return next; };

// Turns one bubble on or off. When it can't, the error's message says why, for the visitor.
export async function setAlert(alert: Alert, on: boolean) {
  if (!supported()) {
    throw new Error(/iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
      ? 'On iPhone and iPad, first add this site to your Home Screen (Share, then Add to Home Screen) and open it from there.'
      : "This browser can't show notifications.");
  }
  // Alerts from before notifications were turned off for the site show as off, so they stay off.
  const lost = Notification.permission !== 'granted';
  // Asked right away: browsers only allow it straight after a click.
  if (on && await Notification.requestPermission() !== 'granted') throw new Error("Notifications are off for this site. Allow them in your browser's settings, then try again.");
  return queue(async () => {
    save(lost ? { alerts: [] } : load()); // stops here if the choice can't be saved
    const rest = load().alerts.filter((a) => alertKey(a) !== alertKey(alert));
    if (on && rest.length >= MAX) throw new Error(`You can have up to ${MAX} alerts on at once.`);
    try { await send(on ? [...rest, alert] : rest); } catch (err) {
      console.warn('alerts:', err);
      throw new Error("Couldn't reach the notification service. Please try again in a moment.");
    }
  });
}

// Browsers can change the address notifications go to: the service is told on the next visit. It also
// hears from this browser once a week, so it knows it's still in use.
export async function refreshAlerts() {
  const { alerts, sent, at = 0 } = load();
  if (!alerts.length || !alertsOn().size) return;
  await queue(async () => {
    const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
    if (!sub || sub.endpoint !== sent || Date.now() - at > RENEW) await send(load().alerts);
  }).catch(() => {}); // tried again next time
}
