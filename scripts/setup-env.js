import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const envLocalPath = path.resolve('.env.local');
const webEnvLocalPath = path.resolve('apps/web/.env.local');

let currentEnv = '';
if (fs.existsSync(envLocalPath)) {
  currentEnv = fs.readFileSync(envLocalPath, 'utf8');
}

const match = currentEnv.match(/VITE_SUPABASE_ANON_KEY=([^\r\n]+)/);
const existingKey = match ? match[1].trim() : '';

if (existingKey && !existingKey.includes('paste_your') && existingKey.length > 30) {
  console.log('VITE_SUPABASE_ANON_KEY is already configured in .env.local.');
  // Sync to apps/web/.env.local
  fs.writeFileSync(webEnvLocalPath, currentEnv);
  process.exit(0);
}

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

console.log('\n--- Supabase Anon Key Setup ---');
console.log('Project: https://ovaxpkexlbsuwszuyaie.supabase.co');
console.log('Please paste your Supabase Project "anon" (public) key:');

rl.question('> ', (key) => {
  const cleanKey = key.trim();
  if (cleanKey.length < 30) {
    console.error('Key is too short. Please rerun and paste a valid anon key.');
    rl.close();
    process.exit(1);
  }

  const newEnvContent = `VITE_SUPABASE_URL=https://ovaxpkexlbsuwszuyaie.supabase.co
VITE_SUPABASE_ANON_KEY=${cleanKey}
VITE_SUPER_ADMIN_EMAIL=admin@authaly.com
VITE_OWNER_PORTAL_EMAIL=autarhaltyta@gmail.com
`;

  fs.writeFileSync(envLocalPath, newEnvContent);
  fs.writeFileSync(webEnvLocalPath, newEnvContent);
  console.log('Successfully configured .env.local and apps/web/.env.local (excluded from Git).');
  rl.close();
});
