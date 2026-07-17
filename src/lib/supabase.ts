import { createClient } from '@supabase/supabase-js';
import type { Database } from './database.types';

const url = import.meta.env.PUBLIC_SUPABASE_URL;
const anonKey = import.meta.env.PUBLIC_SUPABASE_ANON_KEY;

/**
 * True only when real project values are present. When false the UI shows a
 * "fill in your .env" message instead of letting network calls fail opaquely.
 * We avoid throwing at import time so the island still hydrates and can render
 * that message.
 */
export const isSupabaseConfigured = Boolean(
  url && anonKey && !url.includes('YOUR_PROJECT_REF'),
);

/**
 * Single browser-side Supabase client. The client persists and refreshes the
 * anonymous session itself (localStorage), so there is no hand-rolled token or
 * UUID scheme anywhere — identity is `auth.uid()` from the signed JWT.
 *
 * Placeholder fallbacks keep createClient from throwing when unconfigured;
 * `isSupabaseConfigured` gates any actual use.
 */
export const supabase = createClient<Database>(
  url || 'https://placeholder.supabase.co',
  anonKey || 'placeholder-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  },
);
