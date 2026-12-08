// Authaly: gives a signed-in person short-lived relay (TURN) passwords for live classes, so video works on mobile
// networks that block direct links. Turn "Verify JWT" OFF for this function: it checks the sign-in itself below.
// Secrets to set in Supabase (never in the app): CF_TURN_KEY_ID and CF_TURN_API_TOKEN, from Cloudflare Realtime > TURN.
// SUPABASE_URL and SUPABASE_ANON_KEY are provided by Supabase automatically.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.47.10';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return reply(405, { error: 'POST only' });

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return reply(401, { error: 'Sign in first' });
  const auth = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false } });
  const { data, error } = await auth.auth.getUser(token);
  if (error || !data.user) return reply(401, { error: 'Sign in first' });

  const id = Deno.env.get('CF_TURN_KEY_ID');
  const secret = Deno.env.get('CF_TURN_API_TOKEN');
  if (!id || !secret) return reply(200, { iceServers: [], configured: false });

  try {
    const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(id)}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: 43200 }),
      signal: AbortSignal.timeout(6000),
    });
    if (!r.ok) return reply(200, { iceServers: [], configured: true, error: r.status });
    const j = (await r.json()) as { iceServers?: unknown };
    return reply(200, { iceServers: Array.isArray(j.iceServers) ? j.iceServers : [], configured: true });
  } catch {
    return reply(200, { iceServers: [], configured: true, error: 'relay service did not answer' });
  }
});
