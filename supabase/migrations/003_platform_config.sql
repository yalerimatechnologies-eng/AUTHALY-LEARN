-- AUTHALY 003: Platform Configuration

CREATE TABLE IF NOT EXISTS public.platform_config (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  description text,
  is_public boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.platform_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "config_read_public_or_admin" ON public.platform_config;
CREATE POLICY "config_read_public_or_admin" ON public.platform_config
  FOR SELECT TO authenticated, anon
  USING (is_public = true OR public.is_super_admin());

DROP POLICY IF EXISTS "config_admin_manage" ON public.platform_config;
CREATE POLICY "config_admin_manage" ON public.platform_config
  FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

INSERT INTO public.platform_config (key, value, description, is_public) VALUES
  ('app_info', '{"name":"Authaly","version":"1.0.0","tagline":"Premium Unified Learning Platform"}', 'Global application metadata', true),
  ('auth_settings', '{"mfa_enforced_for_admins":true,"session_timeout_minutes":60,"max_login_attempts":5}', 'Authentication security rules', false),
  ('learning_features', '{"low_bandwidth_audio":true,"notes_enabled":true,"quizzes_enabled":true,"video_live":false}', 'Active learning modules', true)
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
