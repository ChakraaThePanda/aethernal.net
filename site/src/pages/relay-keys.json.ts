import { relayKeys } from '../data/characters';

// The keys allowed to send, for the Relay service (relay-worker/). They're the public halves.
export const GET = () => new Response(JSON.stringify(relayKeys), { headers: { 'Content-Type': 'application/json' } });
