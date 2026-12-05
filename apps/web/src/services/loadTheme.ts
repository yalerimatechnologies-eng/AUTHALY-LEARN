import { getSupabaseClient } from './authService';
import { applyTheme } from './theme';

const KEY = 'authaly.theme';

// Cached copy first (no flash on reload), then the published version. Failure keeps defaults.
export async function loadPublishedTheme(): Promise<void> {
  try { applyTheme(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { /* blocked or corrupt */ }
  const { client } = getSupabaseClient();
  if (!client) return;
  const { data, error } = await client.rpc('published_theme');
  if (error || !data) return;
  applyTheme(data);
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* blocked */ }
}
