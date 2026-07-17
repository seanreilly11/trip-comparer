import { supabase } from './supabase';

/**
 * Ensures there is a signed-in identity, creating an anonymous one on first
 * visit (spec §10). The Supabase client stores and refreshes the session
 * itself — nothing to hand-roll. Returns the user's `auth.uid()`.
 */
export async function ensureSession(): Promise<string> {
  const { data: sessionData } = await supabase.auth.getSession();
  if (sessionData.session?.user) {
    return sessionData.session.user.id;
  }

  const { data, error } = await supabase.auth.signInAnonymously();
  if (error) throw error;
  if (!data.user) throw new Error('Anonymous sign-in returned no user.');
  return data.user.id;
}
