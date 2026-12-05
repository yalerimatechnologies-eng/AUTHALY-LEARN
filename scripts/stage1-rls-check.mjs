// Stage 1 authorization check against the LIVE Supabase project, using two STUDENT test accounts.
// Usage (credentials come from your shell, never from files):
//   export TEST_A_EMAIL=... TEST_A_PASSWORD=... TEST_B_EMAIL=... TEST_B_PASSWORD=...
//   node scripts/stage1-rls-check.mjs
// Register both accounts first through /register. Leaves one harmless test message in A's thread.
import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';

function readEnvFile() {
  const out = {};
  for (const f of ['.env.local', '.env']) {
    if (!fs.existsSync(f)) continue;
    for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m) out[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
    }
  }
  return out;
}
const env = { ...readEnvFile(), ...process.env };
const url = env.VITE_SUPABASE_URL || 'https://ovaxpkexlbsuwszuyaie.supabase.co';
const key = env.VITE_SUPABASE_ANON_KEY;
const need = ['TEST_A_EMAIL', 'TEST_A_PASSWORD', 'TEST_B_EMAIL', 'TEST_B_PASSWORD'];
if (!key || need.some((k) => !env[k])) {
  console.error('Missing VITE_SUPABASE_ANON_KEY or TEST_A/B credentials in the environment.');
  process.exit(2);
}

let pass = 0, fail = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : `  -> ${detail}`}`);
  ok ? pass++ : fail++;
};
const mk = () => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

async function login(email, password) {
  const c = mk();
  const { data, error } = await c.auth.signInWithPassword({ email, password });
  if (error) { console.error('Login failed for a test account:', error.message); process.exit(2); }
  return { c, id: data.user.id };
}

const A = await login(env.TEST_A_EMAIL, env.TEST_A_PASSWORD);
const B = await login(env.TEST_B_EMAIL, env.TEST_B_PASSWORD);

// 1. Student message is normalised by the server (spoofed identity is overwritten)
const msgId = crypto.randomUUID();
const ins = await A.c.from('chat_messages').insert({
  id: msgId, sender_id: 'admin-governance-node', sender_name: 'Fake Admin', sender_role: 'super_admin',
  recipient_id: B.id, message_type: 'text', text_content: 'stage1 rls check',
}).select('sender_id,sender_role,thread_id,recipient_id').single();
check('student insert succeeds', !ins.error, ins.error?.message);
check('spoofed admin identity is overwritten', ins.data?.sender_role === 'client' && ins.data?.sender_id === A.id);
check('message is pinned to the sender\'s own thread', ins.data?.thread_id === A.id && ins.data?.recipient_id === 'admin-governance-node');

// 2. Isolation
const bRead = await B.c.from('chat_messages').select('id').eq('thread_id', A.id);
check('student B cannot read student A\'s thread', !bRead.error && (bRead.data ?? []).length === 0, bRead.error?.message);
const aRead = await A.c.from('chat_messages').select('id').eq('id', msgId);
check('student A can read own message', (aRead.data ?? []).length === 1);

// 3. Directory, stats, moderation are admin-only
const dir = await A.c.from('client_directory').select('id');
check('student cannot read client_directory', !dir.error && (dir.data ?? []).length === 0, dir.error?.message);
const stats = await A.c.rpc('admin_student_stats');
check('student cannot call admin_student_stats', !!stats.error);
const mod = await A.c.rpc('chat_moderate_message', { p_id: msgId, p_reason: 'test' });
check('student cannot moderate messages', !!mod.error);
const setEn = await A.c.rpc('chat_set_enabled', { p_enabled: false });
check('student cannot disable chat', !!setEn.error);

// 4. Direct writes are blocked
const upd = await A.c.from('chat_messages').update({ text_content: 'edited' }).eq('id', msgId).select('id');
check('student cannot edit messages directly', !upd.error ? (upd.data ?? []).length === 0 : true);
const del = await A.c.from('chat_messages').delete().eq('id', msgId).select('id');
check('student cannot delete messages directly', !del.error ? (del.data ?? []).length === 0 : true);

// 5. Self-service suspension bypass is closed
const st = await A.c.from('profiles').update({ status: 'suspended' }).eq('id', A.id);
check('student cannot change own account status', !!st.error, 'update was accepted');
const roleIns = await A.c.from('user_roles').insert({ user_id: A.id, role: 'super_admin' });
check('student cannot grant self a role', !!roleIns.error, 'insert was accepted');

// 6. Voice storage rules
const blob = new Blob([new Uint8Array(32)], { type: 'audio/webm' });
const own = await A.c.storage.from('voice-notes').upload(`${A.id}/${crypto.randomUUID()}.webm`, blob, { contentType: 'audio/webm' });
check('student can upload into own folder', !own.error, own.error?.message);
const other = await A.c.storage.from('voice-notes').upload(`${B.id}/${crypto.randomUUID()}.webm`, blob, { contentType: 'audio/webm' });
check('student cannot upload into another student\'s folder', !!other.error);
const dataUrl = await A.c.from('chat_messages').insert({
  id: crypto.randomUUID(), sender_id: A.id, sender_name: '', sender_role: 'client',
  recipient_id: 'admin-governance-node', message_type: 'voice', media_storage_path: 'data:audio/webm;base64,AAAA',
});
check('inline data-URL voice messages are rejected', !!dataUrl.error);

// 7. Anonymous access
const anon = mk();
const anonRead = await anon.from('chat_messages').select('id').limit(1);
check('anonymous cannot read chat_messages', !!anonRead.error || (anonRead.data ?? []).length === 0);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
