#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import dotenv from 'dotenv';

const rootDir = process.cwd();
if (fs.existsSync(path.join(rootDir, '.env.local'))) {
  dotenv.config({ path: path.join(rootDir, '.env.local') });
} else {
  dotenv.config();
}

const client = new pg.Client({
  host: 'db.ovaxpkexlbsuwszuyaie.supabase.co',
  port: 5432,
  database: 'postgres',
  user: 'postgres',
  password: process.env.SUPABASE_DB_PASSWORD,
  ssl: { rejectUnauthorized: false },
});

async function inspect() {
  await client.connect();
  console.log('\n📊 === AUTHALY DATABASE INSPECTION ===\n');

  const { rows: tables } = await client.query(`
    SELECT table_name 
    FROM information_schema.tables 
    WHERE table_schema = 'public' 
    ORDER BY table_name;
  `);

  console.log(`Found ${tables.length} tables in public schema:`);
  for (const t of tables) {
    const { rows: rls } = await client.query(`
      SELECT relrowsecurity, relforcerowsecurity 
      FROM pg_class 
      WHERE relname = $1;
    `, [t.table_name]);
    
    const isRls = rls[0]?.relrowsecurity ? '🔒 RLS ENABLED' : '⚠️ NO RLS';
    console.log(` - ${t.table_name.padEnd(28)} [${isRls}]`);
  }

  console.log('\n');
  await client.end();
}

inspect().catch(err => {
  console.error('Inspect error:', err.message);
  process.exit(1);
});
