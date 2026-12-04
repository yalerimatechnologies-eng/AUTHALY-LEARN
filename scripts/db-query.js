#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import readline from 'node:readline';

const PROJECT_REF = 'ovaxpkexlbsuwszuyaie';
const API_URL = `https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`;
const ENV_PATH = path.resolve('.env.local');

function readEnvValue(key) {
  if (!fs.existsSync(ENV_PATH)) return '';
  for (const line of fs.readFileSync(ENV_PATH, 'utf8').split('\n')) {
    const t = line.trim();
    if (t.startsWith(key + '=')) return t.slice(key.length + 1).trim();
  }
  return '';
}

function upsertEnvValue(key, value) {
  let lines = [];
  if (fs.existsSync(ENV_PATH)) {
    lines = fs.readFileSync(ENV_PATH, 'utf8').split('\n')
      .filter((l) => l.trim() !== '' && !l.trim().startsWith(key + '='));
  }
  lines.push(`${key}=${value}`);
  fs.writeFileSync(ENV_PATH, lines.join('\n') + '\n');
}

function askHidden(rl, prompt) {
  return new Promise((resolve) => {
    const original = rl._writeToOutput;
    rl._writeToOutput = () => {};
    rl.question(prompt, (answer) => {
      rl._writeToOutput = original;
      process.stdout.write('\n');
      resolve(answer.trim());
    });
  });
}

function postSql(token, sql) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ query: sql });
    const req = https.request(
      new URL(API_URL),
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
        timeout: 30000,
      },
      (res) => {
        let data = '';
        res.on('data', (c) => { data += c; });
        res.on('end', () => resolve({ status: res.statusCode, body: data }));
      }
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('Request timed out')));
    req.write(body);
    req.end();
  });
}

async function main() {
  const args = process.argv.slice(2);
  let sql = null;
  let label = 'inline query';
  if (args[0] === '--query') {
    sql = args.slice(1).join(' ');
  } else if (args[0]) {
    const file = path.resolve(args[0]);
    if (!fs.existsSync(file)) throw new Error(`File not found: ${file}`);
    sql = fs.readFileSync(file, 'utf8');
    label = path.basename(file);
  } else {
    console.error('Usage: node scripts/db-query.js <sql-file | --query "SQL">');
    process.exit(1);
  }

  let token = readEnvValue('SUPABASE_ACCESS_TOKEN');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  if (!token || token.length < 20 || token.includes('paste')) {
    console.log('A Supabase Personal Access Token is required to run SQL from the terminal.');
    console.log('Create one at: https://supabase.com/dashboard/account/tokens');
    console.log('Input is hidden. Stored only in .env.local (never committed).');
    token = await askHidden(rl, 'Paste access token (sbp_...): ');
    if (!token || token.length < 20) throw new Error('No valid token provided.');
    upsertEnvValue('SUPABASE_ACCESS_TOKEN', token);
    console.log('[OK] Token saved to .env.local.');
  }
  rl.close();

  console.log(`\n[DB] Executing: ${label} (${sql.length} chars)...`);
  const { status, body } = await postSql(token, sql);

  if (status >= 200 && status < 300) {
    console.log(`[OK] Executed successfully (HTTP ${status}).`);
    const preview = body.slice(0, 600);
    if (preview.trim()) console.log('[Result]', preview);
  } else if (status === 401 || status === 403) {
    upsertEnvValue('SUPABASE_ACCESS_TOKEN', '');
    console.error(`[ERROR] HTTP ${status}: token rejected. Re-run to paste a fresh token.`);
    console.error(body.slice(0, 300));
    process.exit(1);
  } else {
    console.error(`[ERROR] HTTP ${status}`);
    console.error(body.slice(0, 800));
    process.exit(1);
  }
}

main().catch((err) => { console.error('[ERROR]', err.message); process.exit(1); });
