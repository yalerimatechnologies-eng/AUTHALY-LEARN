-- AUTHALY 013: Owner Maintenance Portal (authorisation, overview, design versions).
-- Self-contained: needs only the profiles and user_roles tables. Creates the audit log
-- if it is missing. Additive and safe to run more than once. Deletes no records.
BEGIN;

DO $$ BEGIN
  IF to_regclass('public.profiles') IS NULL OR to_regclass('public.user_roles') IS NULL THEN
    RAISE EXCEPTION 'public.profiles and public.user_roles are required (migration 001)';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.audit_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS actor_id uuid,
  ADD COLUMN IF NOT EXISTS actor_email text,
  ADD COLUMN IF NOT EXISTS action text,
  ADD COLUMN IF NOT EXISTS target_resource text,
  ADD COLUMN IF NOT EXISTS target_id text,
  ADD COLUMN IF NOT EXISTS payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Created only if absent, so an existing version is left as it is.
DO $do$ BEGIN
  IF to_regprocedure('public.log_security_event(text,text,text,jsonb)') IS NULL THEN
    CREATE FUNCTION public.log_security_event(p_action text, p_target_resource text,
      p_target_id text DEFAULT NULL, p_payload jsonb DEFAULT '{}'::jsonb)
    RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $f$
    DECLARE v_id uuid;
    BEGIN
      INSERT INTO public.audit_logs (actor_id, actor_email, action, target_resource, target_id, payload)
      VALUES (auth.uid(), (SELECT email FROM auth.users WHERE id = auth.uid()),
              p_action, p_target_resource, p_target_id, p_payload)
      RETURNING id INTO v_id;
      RETURN v_id;
    END $f$;
  END IF;
END $do$;

CREATE OR REPLACE FUNCTION public.is_owner_account(p_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = p_user AND role::text = 'owner');
$$;

-- Owner = 'owner' role in the database AND a verified second factor on this session.
CREATE OR REPLACE FUNCTION public.is_owner()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(auth.jwt()->>'aal','') = 'aal2'
     AND public.is_owner_account(auth.uid())
     AND NOT EXISTS (SELECT 1 FROM public.profiles p
                     WHERE p.id = auth.uid() AND to_jsonb(p)->>'status' = 'suspended');
$$;

-- A Super Administrator must not be able to create, change or remove Owner roles.
DROP POLICY IF EXISTS "owner_role_no_insert" ON public.user_roles;
CREATE POLICY "owner_role_no_insert" ON public.user_roles AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (role::text <> 'owner');
DROP POLICY IF EXISTS "owner_role_no_update" ON public.user_roles;
CREATE POLICY "owner_role_no_update" ON public.user_roles AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (role::text <> 'owner') WITH CHECK (role::text <> 'owner');
DROP POLICY IF EXISTS "owner_role_no_delete" ON public.user_roles;
CREATE POLICY "owner_role_no_delete" ON public.user_roles AS RESTRICTIVE FOR DELETE TO authenticated
  USING (role::text <> 'owner');

-- Nor suspend or edit the Owner's profile.
DROP POLICY IF EXISTS "owner_profile_protected" ON public.profiles;
CREATE POLICY "owner_profile_protected" ON public.profiles AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (id = auth.uid() OR NOT public.is_owner_account(id));

-- Signed-out visitors must not write audit entries.
REVOKE EXECUTE ON FUNCTION public.log_security_event(text, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_security_event(text, text, text, jsonb) TO authenticated;

CREATE TABLE IF NOT EXISTS public.design_draft (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  theme jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.design_versions (
  version bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  theme jsonb NOT NULL,
  published_by uuid,
  published_at timestamptz NOT NULL DEFAULT now());
-- No direct access: everything goes through the functions below.
ALTER TABLE public.design_draft ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.design_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.design_draft, public.design_versions FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.require_owner()
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_owner() THEN RAISE EXCEPTION 'Owner access required' USING ERRCODE = '42501'; END IF;
END $$;

-- Only these keys and value shapes are accepted, so a theme can never carry code.
CREATE OR REPLACE FUNCTION public.valid_theme(t jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT COALESCE(
    jsonb_typeof(t) = 'object'
    AND (t - ARRAY['accent','highlight','surface','radius','fontSize','font']) = '{}'::jsonb
    AND t->>'accent' ~ '^#[0-9a-fA-F]{6}$'
    AND t->>'highlight' ~ '^#[0-9a-fA-F]{6}$'
    AND t->>'surface' ~ '^#[0-9a-fA-F]{6}$'
    AND CASE WHEN jsonb_typeof(t->'radius') = 'number' THEN (t->>'radius')::numeric BETWEEN 0 AND 36 END
    AND CASE WHEN jsonb_typeof(t->'fontSize') = 'number' THEN (t->>'fontSize')::numeric BETWEEN 14 AND 19 END
    AND t->>'font' IN ('system','serif','rounded'), false);
$$;

CREATE OR REPLACE FUNCTION public.owner_save_draft(p_theme jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.require_owner();
  IF NOT public.valid_theme(p_theme) THEN RAISE EXCEPTION 'Invalid theme settings'; END IF;
  INSERT INTO public.design_draft (id, theme) VALUES (true, p_theme)
  ON CONFLICT (id) DO UPDATE SET theme = EXCLUDED.theme, updated_at = now();
  PERFORM public.log_security_event('owner.design.save_draft', 'design', NULL, p_theme);
END $$;

-- Publishes the given theme (what the Owner is looking at) as a new version.
CREATE OR REPLACE FUNCTION public.owner_publish_design(p_theme jsonb)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v bigint;
BEGIN
  PERFORM public.owner_save_draft(p_theme);
  INSERT INTO public.design_versions (theme, published_by) VALUES (p_theme, auth.uid()) RETURNING version INTO v;
  PERFORM public.log_security_event('owner.design.publish', 'design', v::text, p_theme);
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.owner_design_state()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.require_owner();
  RETURN jsonb_build_object(
    'draft', (SELECT theme FROM public.design_draft),
    'versions', (SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.version DESC), '[]') FROM
      (SELECT version, theme, published_at FROM public.design_versions ORDER BY version DESC LIMIT 20) x));
END $$;

-- The live theme is public: login pages need it before anyone signs in.
CREATE OR REPLACE FUNCTION public.published_theme()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT theme FROM public.design_versions ORDER BY version DESC LIMIT 1;
$$;

-- Counts something only if it exists in this database; otherwise 0.
CREATE OR REPLACE FUNCTION public.owner_count(p_needs text, p_sql text)
RETURNS bigint LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE n bigint := 0;
BEGIN
  IF to_regclass(p_needs) IS NOT NULL OR (p_needs LIKE '%(%' AND to_regprocedure(p_needs) IS NOT NULL) THEN
    EXECUTE p_sql INTO n;
  END IF;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.owner_count(text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.owner_overview()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.require_owner();
  RETURN jsonb_build_object(
    'serverTime', now(),
    'accounts', (SELECT COALESCE(jsonb_object_agg(role, n), '{}') FROM
       (SELECT role::text AS role, count(*) AS n FROM public.user_roles GROUP BY 1) r),
    'suspended', (SELECT count(*) FROM public.profiles p WHERE to_jsonb(p)->>'status' = 'suspended'),
    'quizzes', public.owner_count('public.config_list(text)',
       $q$SELECT count(*) FROM public.config_list('live_learning_quizzes_v2')$q$),
    'materials', public.owner_count('public.config_list(text)',
       $q$SELECT count(*) FROM public.config_list('live_learning_materials_v2')$q$),
    'messages', public.owner_count('public.chat_messages', 'SELECT count(*) FROM public.chat_messages'),
    'migrations', jsonb_build_array(
      jsonb_build_object('name', '008 client learning', 'applied', to_regclass('public.quiz_attempts') IS NOT NULL),
      jsonb_build_object('name', '009 notifications', 'applied', to_regclass('public.notifications') IS NOT NULL),
      jsonb_build_object('name', '010 quiz rules', 'applied', to_regclass('public.quiz_starts') IS NOT NULL),
      jsonb_build_object('name', '011 voice storage', 'applied',
        EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND policyname = 'voice_insert')),
      jsonb_build_object('name', '012 exam leave rule', 'applied',
        to_regprocedure('public.record_quiz_leave(text,jsonb)') IS NOT NULL),
      jsonb_build_object('name', '013 owner portal', 'applied', true)),
    'audit', (SELECT COALESCE(jsonb_agg(to_jsonb(a)), '[]') FROM
       (SELECT action, actor_email, created_at FROM public.audit_logs ORDER BY created_at DESC LIMIT 15) a));
END $$;

REVOKE ALL ON FUNCTION public.is_owner(), public.require_owner(), public.owner_save_draft(jsonb),
  public.owner_publish_design(jsonb), public.owner_design_state(), public.owner_overview(),
  public.published_theme(), public.is_owner_account(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_owner(), public.owner_save_draft(jsonb), public.owner_publish_design(jsonb),
  public.owner_design_state(), public.owner_overview(), public.is_owner_account(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.published_theme() TO anon, authenticated;

COMMIT;
SELECT 'Owner portal ready' AS result;
