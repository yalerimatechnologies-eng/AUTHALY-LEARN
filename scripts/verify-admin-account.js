import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import readline from 'node:readline';

const envPath = fs.existsSync('.env.local') ? '.env.local' : '.env';
dotenv.config({ path: path.resolve(envPath) });

const supabaseUrl = process.env.VITE_SUPABASE_URL || 'https://ovaxpkexlbsuwszuyaie.supabase.co';
const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY;
const adminEmail = process.env.VITE_SUPER_ADMIN_EMAIL || 'admin@authaly.com';

if (!supabaseAnonKey || supabaseAnonKey.includes('paste_your')) {
  console.error('Error: VITE_SUPABASE_ANON_KEY is not configured.');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseAnonKey);

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

async function checkAccount() {
  console.log(`\nChecking Super Administrator account (${adminEmail})...`);

  // Attempt login with a dummy probe to check account existence response
  const { error } = await supabase.auth.signInWithPassword({
    email: adminEmail,
    password: '__AUTH_PROBE_NONEXISTENT__',
  });

  if (error && error.message.toLowerCase().includes('invalid login credentials')) {
    console.log(`Account ${adminEmail} is already registered in Supabase Auth.`);
    console.log('You can now log in using your administrator password on the web interface.');
    rl.close();
  } else if (error && error.message.toLowerCase().includes('email not confirmed')) {
    console.log(`Account ${adminEmail} exists but requires email confirmation.`);
    rl.close();
  } else {
    console.log(`Account ${adminEmail} is not yet provisioned.`);
    rl.question('Would you like to provision this Super Administrator account now? (y/n): ', async (answer) => {
      if (answer.toLowerCase().startsWith('y')) {
        rl.question('Enter a strong initial password for admin@authaly.com: ', async (pwd) => {
          const trimmed = pwd.trim();
          if (trimmed.length < 8) {
            console.error('Password must be at least 8 characters long.');
            rl.close();
            return;
          }

          const { data, error: signUpErr } = await supabase.auth.signUp({
            email: adminEmail,
            password: trimmed,
            options: {
              data: {
                full_name: 'Authaly Super Administrator',
                role: 'super_admin',
              },
            },
          });

          if (signUpErr) {
            console.error('Provisioning error:', signUpErr.message);
          } else {
            console.log('Super Administrator account provisioned successfully!');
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

checkAccount();
