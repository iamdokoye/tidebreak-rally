/**
 * Hands each player a short-lived pass to Cloudflare's relay, for networks that block direct play.
 * The key stays here as a secret; the game only ever sees passes that expire. Setup is in the README.
 */
const LIFE = 6 * 3600;

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') ?? '';
    const allowed = env.ORIGINS.split(',').map((o) => o.trim());
    if (!allowed.includes(origin)) return new Response('Not allowed', { status: 403 });
    const headers = { 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Cache-Control': 'no-store' };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method !== 'GET') return new Response('Not allowed', { status: 405, headers });
    // An Origin header can be faked outside a browser, so also cap how often one address may ask.
    const { success } = await env.LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') ?? 'unknown' });
    if (!success) return new Response('Too many requests', { status: 429, headers });

    const reply = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: LIFE }),
    });
    if (!reply.ok) return new Response('The relay is not answering', { status: 502, headers });
    const { iceServers } = await reply.json();
    return Response.json({ iceServers }, { headers });
  },
};
