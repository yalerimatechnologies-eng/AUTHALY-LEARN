import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { createClient } from '@supabase/supabase-js';

function getEnvValue(key) {
  for (const file of ['.env.local', 'apps/web/.env.local', '.env']) {
    const full = path.resolve(file);
    if (!fs.existsSync(full)) continue;
    const content = fs.readFileSync(full, 'utf8');
    for (const line of content.split('\n')) {
      const trimmed = line.trim();
      if (trimmed.startsWith(`${key}=`)) {
        return trimmed.slice(key.length + 1).trim();
      }
    }
  }
  return '';
}

const supabaseUrl = getEnvValue('VITE_SUPABASE_URL') || 'https://ovaxpkexlbsuwszuyaie.supabase.co';
const supabaseAnonKey = getEnvValue('VITE_SUPABASE_ANON_KEY') || getEnvValue('SUPABASE_ANON_KEY');
const adminEmail = 'admin@authaly.com';

if (!supabaseAnonKey || supabaseAnonKey.includes('paste_your')) {
  console.error('❌ Error: VITE_SUPABASE_ANON_KEY is not configured. Run "node scripts/configure-env.js" first.');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseAnonKey);

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

async function main() {
  console.log(`\n🔍 Checking account status for ${adminEmail}...`);

  const { error } = await supabase.auth.signInWithPassword({
    email: adminEmail,
    password: '__PROBE_PASSWORD_CHECK__',
  });

  if (error && /invalid login|invalid credentials/i.test(error.message)) {
    console.log(`✅ Account "${adminEmail}" is already registered in Supabase Auth.`);
    console.log('You can log in directly on the web interface with your password.');
    rl.close();
  } else if (error && /not confirmed/i.test(error.message)) {
    console.log(`⚠️ Account "${adminEmail}" exists but email confirmation is pending.`);
    rl.close();
  } else {
    console.log(`ℹ️ Account "${adminEmail}" is not yet created.`);
    rl.question('Create/register this Super Administrator account now? (y/n): ', async (answer) => {
      if (answer.toLowerCase().startsWith('y')) {
        rl.question('Set password for admin@authaly.com (min 8 chars): ', async (pwd) => {
          const cleanPwd = pwd.trim();
          if (cleanPwd.length < 8) {
            console.error('❌ Password must be at least 8 characters.');
            rl.close();
            return;
          }

          const { data, error: signUpErr } = await supabase.auth.signUp({
            email: adminEmail,
            password: cleanPwd,
            options: {
              data: {
                full_name: 'Authaly Super Administrator',
                role: 'super_admin',
              },
            },
          });

          if (signUpErr) {
            console.error('❌ Registration failed:', signUpErr.message);
          } else {
            console.log('🎉 Super Administrator account created successfully!');
            console.log(`User ID: ${data.user?.id}`);
          }
          rl.close();
        });
      } else {
        rl.close();
      }
    });
  }
}

main().catch((err) => {
  console.error('Error:', err.message);
  rl.close();
});
