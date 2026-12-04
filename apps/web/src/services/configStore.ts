import { getSupabaseClient } from './authService';

interface Schema {
  keyCol: string;
  valCol: string;
}

// Migration 003 defines key/value; earlier code assumed config_key/config_value.
const SCHEMAS: Schema[] = [
  { keyCol: 'key', valCol: 'value' },
  { keyCol: 'config_key', valCol: 'config_value' },
];

let active: Schema | null = null;
let lastError: string | null = null;

export function getConfigSyncError(): string | null {
  return lastError;
}

function isMissingColumn(err: { code?: string; message?: string }): boolean {
  return (
    err.code === '42703' ||
    err.code === 'PGRST204' ||
    /column .* does not exist|could not find the/i.test(err.message ?? '')
  );
}

function describe(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export async function loadConfig<T>(key: string): Promise<T | null> {
  const { client } = getSupabaseClient();
  if (!client) return null;

  for (const schema of active ? [active] : SCHEMAS) {
    try {
      const { data, error } = await client
        .from('platform_config')
        .select(schema.valCol)
        .eq(schema.keyCol, key)
        .maybeSingle();

      if (error) {
        if (!active && isMissingColumn(error)) continue;
        lastError = error.message;
        console.warn('[authaly:config_load]', key, error.message);
        return null;
      }
      active = schema;
      lastError = null;
      const row = data as unknown as Record<string, unknown> | null;
      return row ? (row[schema.valCol] as T) : null;
    } catch (e) {
      lastError = describe(e);
      return null;
    }
  }
  lastError = 'platform_config has neither key/value nor config_key/config_value columns.';
  console.warn('[authaly:config_load]', lastError);
  return null;
}

export async function saveConfig(key: string, value: unknown): Promise<boolean> {
  const { client } = getSupabaseClient();
  if (!client) return false;

  for (const schema of active ? [active] : SCHEMAS) {
    try {
      const row: Record<string, unknown> = {
        [schema.keyCol]: key,
        [schema.valCol]: value,
        updated_at: new Date().toISOString(),
      };
      const { error } = await client
        .from('platform_config')
        .upsert(row, { onConflict: schema.keyCol });

      if (error) {
        if (!active && isMissingColumn(error)) continue;
        lastError = error.message;
        console.warn('[authaly:config_save]', key, error.message);
        return false;
      }
      active = schema;
      lastError = null;
      return true;
    } catch (e) {
      lastError = describe(e);
      return false;
    }
  }
  lastError = 'platform_config has neither key/value nor config_key/config_value columns.';
  return false;
}
