// Authaly: Paystack webhook. Runs inside Supabase (Edge Function). Turn "Verify JWT" OFF for this function,
// because Paystack signs its own calls. Needs the secret PAYSTACK_SECRET_KEY (set in Supabase, never in the app).
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.47.10';

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
async function sign(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body)));
}
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i += 1) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const reply = (status: number, text: string) => new Response(text, { status });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply(405, 'POST only');
  const secret = Deno.env.get('PAYSTACK_SECRET_KEY');
  if (!secret) return reply(500, 'Secret key not set');
  const raw = await req.text();
  const given = req.headers.get('x-paystack-signature') ?? '';
  if (!same(await sign(secret, raw), given)) return reply(401, 'Bad signature');

  let evt: { event?: string; data?: { id?: number; reference?: string } };
  try { evt = JSON.parse(raw); } catch { return reply(400, 'Bad body'); }
  if (evt.event !== 'charge.success' || !evt.data?.reference) return reply(200, 'Ignored');

  // Never trust the message alone: ask Paystack directly whether this payment really succeeded.
  const ref = evt.data.reference;
  const v = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(ref)}`, { headers: { Authorization: `Bearer ${secret}` } });
  if (!v.ok) return reply(502, 'Could not verify');
  const j = await v.json() as { status?: boolean; data?: { status?: string; amount?: number; currency?: string; reference?: string; id?: number } };
  if (!j.status || j.data?.status !== 'success' || j.data.reference !== ref) return reply(200, 'Not a successful payment');

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data, error } = await db.rpc('payment_confirm_online', {
    p_reference: ref, p_amount_kobo: j.data.amount ?? 0, p_currency: j.data.currency ?? '', p_event_key: `paystack-${j.data.id ?? evt.data.id ?? ref}`,
  });
  if (error) return reply(500, 'Database error');
  return reply(200, String(data));
});
