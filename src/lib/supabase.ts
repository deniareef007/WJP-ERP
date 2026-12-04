/**
 * Konfigurasi koneksi Supabase untuk WinataERP (PT Winata Jaya Packindo).
 * Dapat langsung di-publish ke Netlify maupun subdomain erp.wjp.co.id
 * tanpa kendala domain/rules Firebase.
 *
 * ============================================================================
 * SQL SETUP (Paste 1x di Supabase Dashboard -> SQL Editor -> Run):
 * ============================================================================
 *
 * CREATE TABLE IF NOT EXISTS public.erp_collections (
 *   collection_name TEXT PRIMARY KEY,
 *   data JSONB NOT NULL DEFAULT '[]'::jsonb,
 *   updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
 * );
 *
 * ALTER TABLE public.erp_collections ENABLE ROW LEVEL SECURITY;
 *
 * DROP POLICY IF EXISTS "erp_collections_authenticated_all" ON public.erp_collections;
 * CREATE POLICY "erp_collections_authenticated_all"
 *   ON public.erp_collections
 *   FOR ALL
 *   TO authenticated
 *   USING (true)
 *   WITH CHECK (true);
 *
 * DO $$
 * BEGIN
 *   IF NOT EXISTS (
 *     SELECT 1 FROM pg_publication_tables
 *     WHERE pubname = 'supabase_realtime'
 *       AND schemaname = 'public'
 *       AND tablename = 'erp_collections'
 *   ) THEN
 *     ALTER PUBLICATION supabase_realtime ADD TABLE public.erp_collections;
 *   END IF;
 * END $$;
 *
 * ============================================================================
 */

import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL?.trim() || 'https://befueudprlkmxokzivwj.supabase.co';

// Publishable browser key (public key — akses data tetap dijaga oleh RLS Supabase).
// JANGAN pernah memasukkan SUPABASE_SECRET_KEY (sb_secret_...) ke kode browser/Vite.
const configuredBrowserKey =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ||
  import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ||
  '';

export const SUPABASE_PUBLISHABLE_KEY =
  configuredBrowserKey && !configuredBrowserKey.startsWith('sb_secret_')
    ? configuredBrowserKey
    : 'sb_publishable_ff60goMHWm97Z6nH-cp11w_8O0Ld7lr';

export const SUPABASE_ANON_KEY = SUPABASE_PUBLISHABLE_KEY;

export const ERP_COLLECTIONS_TABLE = 'erp_collections';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storageKey: 'winata-erp-supabase-auth',
  },
  realtime: {
    params: {
      eventsPerSecond: 10,
    },
  },
});

export interface SupabasePublicAuthSettings {
  googleEnabled: boolean;
  emailConfirmRequired: boolean;
}

export async function fetchSupabaseAuthSettings(): Promise<SupabasePublicAuthSettings> {
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: SUPABASE_ANON_KEY },
    });
    if (!res.ok) {
      return { googleEnabled: false, emailConfirmRequired: false };
    }
    const json = (await res.json()) as {
      external?: { google?: boolean };
      mailer_autoconfirm?: boolean;
    };
    return {
      googleEnabled: Boolean(json.external?.google),
      emailConfirmRequired: json.mailer_autoconfirm === false,
    };
  } catch {
    return { googleEnabled: false, emailConfirmRequired: false };
  }
}

export const ERP_COLLECTIONS_SQL = `CREATE TABLE IF NOT EXISTS public.erp_collections (
  collection_name TEXT PRIMARY KEY,
  data JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.erp_collections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "erp_collections_authenticated_all" ON public.erp_collections;
CREATE POLICY "erp_collections_authenticated_all"
  ON public.erp_collections
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'erp_collections'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.erp_collections;
  END IF;
END $$;`;
