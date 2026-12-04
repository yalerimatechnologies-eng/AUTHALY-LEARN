#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import dotenv from 'dotenv';

// Load .env.local first, then .env
const rootDir = process.cwd();
if (fs.existsSync(path.join(rootDir, '.env.local'))) {
  dotenv.config({ path: path.join(rootDir, '.env.local') });
} else {
  dotenv.config();
}

const dbPassword = process.env.SUPABASE_DB_PASSWORD;
if (!dbPassword || dbPassword.includes('paste_your_db_password')) {
  console.error('\n❌ ERROR: SUPABASE_DB_PASSWORD is missing in .env.local');
  console.error('Please edit .env.local in Termux and set SUPABASE_DB_PASSWORD to your database password.\n');
  process.exit(1);
}

const client = new pg.Client({
  host: 'db.ovaxpkexlbsuwszuyaie.supabase.co',
  port: 5432,
  database: 'postgres',
  user: 'postgres',
  password: dbPassword,
  ssl: { rejectUnauthorized: false },
});

async function run() {
  console.log('🔌 Connecting to Authaly Supabase Database (ovaxpkexlbsuwszuyaie)...');
  await client.connect();
  console.log('✅ Connected successfully.');

  // Create migrations table if not exists
  await client.query(`
    CREATE TABLE IF NOT EXISTS public._schema_migrations (
      version text PRIMARY KEY,
      applied_at timestamptz DEFAULT timezone('utc'::text, now()) NOT NULL
    );
  `);

  const migrationsDir = path.join(rootDir, 'supabase', 'migrations');
  const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();

  for (const file of files) {
    const version = file.replace('.sql', '');
    const { rows } = await client.query('SELECT version FROM public._schema_migrations WHERE version = $1', [version]);

    if (rows.length > 0) {
      console.log(`⏩ [Skipping] ${file} (already applied)`);
      continue;
    }

    console.log(`⚡ [Applying] ${file}...`);
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf-8');

    await client.query('BEGIN');
    try {
      await client.query(sql);
      await client.query('INSERT INTO public._schema_migrations (version) VALUES ($1)', [version]);
      await client.query('COMMIT');
      console.log(`✅ [Applied]  ${file}`);
    } catch (err) {
      await client.query('ROLLBACK');
      console.error(`❌ [Failed]   ${file}:`, err.message);
      process.exit(1);
    }
  }

  console.log('\n🎉 All pending migrations applied successfully!\n');
  await client.end();
}

run().catch((err) => {
  console.error('Migration error:', err.message);
  process.exit(1);
});
