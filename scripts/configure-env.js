import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const rootEnv = path.resolve('.env.local');
const webEnv = path.resolve('apps/web/.env.local');

function parseEnv(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const content = fs.readFileSync(filePath, 'utf8');
  const result = {};
  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx > 0) {
      result[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim();
    }
  }
  return result;
}

const current = { ...parseEnv(rootEnv), ...parseEnv(webEnv) };
const existingKey = current['VITE_SUPABASE_ANON_KEY'] || current['SUPABASE_ANON_KEY'] || '';

if (existingKey && !existingKey.includes('paste_your') && existingKey.length > 30) {
  console.log('✅ VITE_SUPABASE_ANON_KEY is already configured in .env.local.');
  const content = `VITE_SUPABASE_URL=https://ovaxpkexlbsuwszuyaie.supabase.co
VITE_SUPABASE_ANON_KEY=${existingKey}
VITE_SUPER_ADMIN_EMAIL=admin@authaly.com
VITE_OWNER_PORTAL_EMAIL=autarhaltyta@gmail.com
`;
  fs.writeFileSync(rootEnv, content);
  fs.writeFileSync(webEnv, content);
  console.log('✅ Synced to apps/web/.env.local.');
  process.exit(0);
}

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

console.log('\n======================================================');
console.log('  AUTHALY SUPABASE PUBLIC KEY CONFIGURATION');
console.log('  Project URL: https://ovaxpkexlbsuwszuyaie.supabase.co');
console.log('======================================================');
console.log('Please paste your Supabase Project "anon" (public) key:');

rl.question('> ', (key) => {
  const clean = key.trim();
  if (clean.length < 30) {
    console.error('❌ Key is too short. Please run "node scripts/configure-env.js" and provide a valid key.');
    rl.close();
    process.exit(1);
  }

  const content = `VITE_SUPABASE_URL=https://ovaxpkexlbsuwszuyaie.supabase.co
VITE_SUPABASE_ANON_KEY=${clean}
VITE_SUPER_ADMIN_EMAIL=admin@authaly.com
VITE_OWNER_PORTAL_EMAIL=autarhaltyta@gmail.com
`;

  fs.writeFileSync(rootEnv, content);
  fs.writeFileSync(webEnv, content);
  console.log('✅ Environment configuration saved successfully (excluded from Git).');
  rl.close();
});
