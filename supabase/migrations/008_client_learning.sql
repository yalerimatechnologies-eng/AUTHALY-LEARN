-- AUTHALY 008: Client learning system + security hardening.
-- Self-contained: run ONLY this file. Safe to run more than once.
-- Works with user_roles.role as text or enum, and platform_config using
-- key/value or config_key/config_value. Deletes no existing records.
BEGIN;

DO $$ BEGIN CREATE TYPE public.user_role AS ENUM ('super_admin','owner','instructor','student');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE, email text);
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS full_name text,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.user_role NOT NULL, UNIQUE (user_id, role));

CREATE TABLE IF NOT EXISTS public.platform_config (
  key text PRIMARY KEY, value jsonb NOT NULL, description text,
  is_public boolean NOT NULL DEFAULT false, updated_by uuid, updated_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS public.chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), sender_id text NOT NULL, sender_name text NOT NULL,
  sender_role text NOT NULL, recipient_id text NOT NULL DEFAULT 'broadcast',
  message_type text NOT NULL DEFAULT 'text', text_content text, media_storage_path text,
  duration_seconds integer, created_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS public.client_directory (
  id text PRIMARY KEY, auth_user_id uuid UNIQUE, full_name text NOT NULL, email text NOT NULL UNIQUE,
  network_quality text NOT NULL DEFAULT 'good', network_speed_mbps numeric NOT NULL DEFAULT 0,
  is_online boolean NOT NULL DEFAULT false, last_seen_at timestamptz NOT NULL DEFAULT now(),
  listening_minutes integer NOT NULL DEFAULT 0, completed_quizzes integer NOT NULL DEFAULT 0,
  downloaded_materials integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now());

-- Report every remaining incompatibility at once, before changing behaviour.
DO $$ DECLARE problems text; BEGIN
  SELECT string_agg(format('%s.%s is %s (need %s)', w.t, w.c, COALESCE(i.udt_name,'MISSING'), w.ty), '; ')
  INTO problems
  FROM (VALUES
    ('profiles','id','uuid'),('user_roles','user_id','uuid'),
    ('chat_messages','id','uuid'),('chat_messages','sender_id','text'),('chat_messages','recipient_id','text'),
    ('chat_messages','sender_name','text'),('chat_messages','sender_role','text'),
    ('chat_messages','text_content','text'),('chat_messages','media_storage_path','text'),
    ('client_directory','id','text'),('client_directory','auth_user_id','uuid'),
    ('client_directory','email','text'),('client_directory','full_name','text'),
    ('client_directory','is_online','bool'),('client_directory','last_seen_at','timestamptz'),
    ('client_directory','completed_quizzes','int4'),('client_directory','created_at','timestamptz')
  ) AS w(t,c,ty)
  LEFT JOIN information_schema.columns i
    ON i.table_schema='public' AND i.table_name=w.t AND i.column_name=w.c
  WHERE i.udt_name IS NULL OR (i.udt_name <> w.ty AND NOT (w.ty='text' AND i.udt_name='varchar'));

  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='platform_config'
      AND column_name IN ('key','value')) < 2
     AND (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='platform_config'
      AND column_name IN ('config_key','config_value')) < 2 THEN
    problems := concat_ws('; ', problems, 'platform_config columns are: ' ||
      (SELECT string_agg(column_name, ',') FROM information_schema.columns
       WHERE table_schema='public' AND table_name='platform_config'));
  END IF;
  IF problems IS NOT NULL THEN RAISE EXCEPTION 'SCHEMA MISMATCH (send this to your engineer): %', problems; END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS client_directory_email_uq ON public.client_directory(email);
CREATE UNIQUE INDEX IF NOT EXISTS client_directory_auth_uq ON public.client_directory(auth_user_id);

CREATE OR REPLACE FUNCTION public.has_role(target_user_id uuid, check_role public.user_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles
                 WHERE user_id = target_user_id AND role::text = check_role::text);
$$;

-- Super admin rights now require a verified second factor (aal2) in the database.
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(auth.jwt()->>'aal','') = 'aal2'
     AND public.has_role(auth.uid(), 'super_admin'::public.user_role);
$$;

CREATE OR REPLACE FUNCTION public.is_active_user()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND status = 'active');
$$;

-- Registration never grants a privileged role, whatever the email.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (NEW.id, NEW.email, COALESCE(NEW.raw_user_meta_data->>'full_name',''))
  ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email, updated_at = now();
  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = NEW.id) THEN
    INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'student');
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created AFTER INSERT OR UPDATE OF email, raw_user_meta_data ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_directory ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_select_own_or_admin" ON public.profiles FOR SELECT TO authenticated
  USING (auth.uid() = id OR public.is_super_admin());
DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own" ON public.profiles FOR UPDATE TO authenticated
  USING (auth.uid() = id) WITH CHECK (auth.uid() = id);
DROP POLICY IF EXISTS "profiles_update_admin" ON public.profiles;
CREATE POLICY "profiles_update_admin" ON public.profiles FOR UPDATE TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());
DROP POLICY IF EXISTS "user_roles_select_own_or_admin" ON public.user_roles;
CREATE POLICY "user_roles_select_own_or_admin" ON public.user_roles FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR public.is_super_admin());
DROP POLICY IF EXISTS "user_roles_admin_manage" ON public.user_roles;
CREATE POLICY "user_roles_admin_manage" ON public.user_roles FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());
DROP POLICY IF EXISTS "config_admin_manage" ON public.platform_config;
CREATE POLICY "config_admin_manage" ON public.platform_config FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());
GRANT SELECT, UPDATE ON public.profiles TO authenticated;
GRANT SELECT ON public.user_roles, public.client_directory TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.platform_config, public.chat_messages TO authenticated;

-- Users cannot change their own status, email or metadata.
CREATE OR REPLACE FUNCTION public.protect_profile_columns()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_super_admin() THEN
    NEW.status := OLD.status;
    NEW.metadata := OLD.metadata;
    NEW.created_at := OLD.created_at;
    IF current_user = 'authenticated' THEN NEW.email := OLD.email; END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS protect_profile_columns ON public.profiles;
CREATE TRIGGER protect_profile_columns BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_columns();

-- Client directory is maintained by the database.
-- Counting rule: one row with auth_user_id per account that has role 'student'
-- and no super_admin/owner/instructor role. Includes unverified and suspended.
ALTER TABLE public.client_directory ADD COLUMN IF NOT EXISTS account_status text NOT NULL DEFAULT 'active';
ALTER TABLE public.client_directory ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.sync_client(p_user uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p public.profiles%ROWTYPE; v_name text; v_verified boolean;
BEGIN
  SELECT * INTO p FROM public.profiles WHERE id = p_user;
  IF NOT FOUND
     OR NOT public.has_role(p_user, 'student')
     OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = p_user AND role <> 'student') THEN
    DELETE FROM public.client_directory WHERE auth_user_id = p_user;
    RETURN;
  END IF;
  v_name := COALESCE(NULLIF(trim(p.full_name),''), split_part(p.email,'@',1));
  SELECT email_confirmed_at IS NOT NULL INTO v_verified FROM auth.users WHERE id = p_user;

  UPDATE public.client_directory SET full_name = v_name, email = p.email,
    account_status = p.status::text, email_verified = COALESCE(v_verified,false)
  WHERE auth_user_id = p_user;
  IF NOT FOUND THEN
    INSERT INTO public.client_directory (id, auth_user_id, full_name, email, account_status, email_verified, created_at)
    VALUES (p_user::text, p_user, v_name, p.email, p.status::text, COALESCE(v_verified,false), p.created_at)
    ON CONFLICT (email) DO UPDATE SET auth_user_id = EXCLUDED.auth_user_id,
      full_name = EXCLUDED.full_name, account_status = EXCLUDED.account_status,
      email_verified = EXCLUDED.email_verified;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.sync_client(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.trg_sync_client()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_TABLE_NAME = 'user_roles' THEN
    PERFORM public.sync_client(CASE WHEN TG_OP = 'DELETE' THEN OLD.user_id ELSE NEW.user_id END);
  ELSE
    PERFORM public.sync_client(CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END);
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS sync_client_roles ON public.user_roles;
CREATE TRIGGER sync_client_roles AFTER INSERT OR UPDATE OR DELETE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.trg_sync_client();
DROP TRIGGER IF EXISTS sync_client_profiles ON public.profiles;
CREATE TRIGGER sync_client_profiles AFTER INSERT OR UPDATE OR DELETE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.trg_sync_client();
DROP TRIGGER IF EXISTS sync_client_verified ON auth.users;
CREATE TRIGGER sync_client_verified AFTER UPDATE OF email_confirmed_at ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.trg_sync_client();

-- Backfill existing accounts.
INSERT INTO public.profiles (id, email, full_name)
SELECT id, email, COALESCE(raw_user_meta_data->>'full_name','') FROM auth.users
WHERE email IS NOT NULL ON CONFLICT (id) DO NOTHING;
INSERT INTO public.user_roles (user_id, role)
SELECT u.id, 'student' FROM auth.users u
WHERE NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = u.id);
SELECT public.sync_client(id) FROM public.profiles;

DROP POLICY IF EXISTS "client_directory_read_authenticated" ON public.client_directory;
DROP POLICY IF EXISTS "client_directory_read_own_or_admin" ON public.client_directory;
CREATE POLICY "client_directory_read_own_or_admin" ON public.client_directory
  FOR SELECT TO authenticated USING (auth_user_id = auth.uid() OR public.is_super_admin());
DROP POLICY IF EXISTS "client_directory_super_admin_write" ON public.client_directory;
CREATE POLICY "client_directory_super_admin_write" ON public.client_directory
  FOR ALL TO authenticated USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

CREATE OR REPLACE FUNCTION public.touch_presence(p_online boolean DEFAULT true)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.client_directory SET is_online = p_online, last_seen_at = now()
  WHERE auth_user_id = auth.uid();
$$;

-- Chat: clients see only broadcasts and their own thread.
DROP POLICY IF EXISTS "chat_messages_read_authenticated" ON public.chat_messages;
DROP POLICY IF EXISTS "chat_messages_insert_authenticated" ON public.chat_messages;
DROP POLICY IF EXISTS "chat_read" ON public.chat_messages;
CREATE POLICY "chat_read" ON public.chat_messages FOR SELECT TO authenticated USING (
  public.is_super_admin() OR (public.is_active_user() AND
    (recipient_id = 'ALL_CLIENTS' OR recipient_id = auth.uid()::text OR sender_id = auth.uid()::text)));
DROP POLICY IF EXISTS "chat_insert" ON public.chat_messages;
CREATE POLICY "chat_insert" ON public.chat_messages FOR INSERT TO authenticated WITH CHECK (
  public.is_super_admin() OR (public.is_active_user()
    AND sender_id = auth.uid()::text AND sender_role = 'client'
    AND recipient_id = 'admin-governance-node'
    AND length(COALESCE(text_content,'')) <= 4000
    AND length(COALESCE(media_storage_path,'')) <= 700000
    AND (media_storage_path IS NULL OR media_storage_path LIKE 'data:audio/%')));
DROP POLICY IF EXISTS "chat_admin_update" ON public.chat_messages;
CREATE POLICY "chat_admin_update" ON public.chat_messages FOR UPDATE TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Learning content. Raw rows stay private because they hold quiz answers.
DO $$ DECLARE k text; BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public'
             AND table_name='platform_config' AND column_name='is_public') THEN
    SELECT column_name INTO k FROM information_schema.columns WHERE table_schema='public'
      AND table_name='platform_config' AND column_name IN ('key','config_key') ORDER BY column_name DESC LIMIT 1;
    EXECUTE format('UPDATE public.platform_config SET is_public = false WHERE %I IN (%L,%L,%L)', k,
      'live_learning_materials_v2','live_learning_quizzes_v2','live_announcements_v2');
  END IF;
END $$;

-- Reads a setting under either column naming, stored as jsonb or JSON text.
CREATE OR REPLACE FUNCTION public.config_value_of(p_key text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v jsonb;
BEGIN
  SELECT COALESCE(to_jsonb(c)->'value', to_jsonb(c)->'config_value') INTO v
  FROM public.platform_config c
  WHERE COALESCE(to_jsonb(c)->>'key', to_jsonb(c)->>'config_key') = p_key LIMIT 1;
  IF jsonb_typeof(v) = 'string' THEN
    BEGIN v := (v #>> '{}')::jsonb; EXCEPTION WHEN others THEN RETURN NULL; END;
  END IF;
  RETURN v;
END $$;
REVOKE ALL ON FUNCTION public.config_value_of(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.config_list(p_key text)
RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT e FROM jsonb_array_elements(
    CASE WHEN jsonb_typeof(public.config_value_of(p_key))='array'
         THEN public.config_value_of(p_key) ELSE '[]'::jsonb END) e;
$$;
REVOKE ALL ON FUNCTION public.config_list(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.learner_content()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_active_user() THEN RAISE EXCEPTION 'Account is not active'; END IF;
  RETURN jsonb_build_object(
    'materials', (SELECT COALESCE(jsonb_agg((m - 'dataUrl') || jsonb_build_object('hasFile', m ? 'dataUrl')), '[]')
                  FROM public.config_list('live_learning_materials_v2') m),
    'announcements', (SELECT COALESCE(jsonb_agg(a - 'authorEmail'), '[]')
                  FROM public.config_list('live_announcements_v2') a),
    'quizzes', (SELECT COALESCE(jsonb_agg((q - 'questions') || jsonb_build_object('questions',
                    (SELECT COALESCE(jsonb_agg(x - 'correctIndex' ORDER BY n), '[]')
                     FROM jsonb_array_elements(q->'questions') WITH ORDINALITY AS t(x,n)))), '[]')
                  FROM public.config_list('live_learning_quizzes_v2') q
                  WHERE q->>'isPublished' = 'true'));
END $$;

CREATE OR REPLACE FUNCTION public.material_file(p_id text)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_active_user() THEN RAISE EXCEPTION 'Account is not active'; END IF;
  IF public.config_value_of('platform_governance_rules')->>'allowStudentFileDownload' = 'false' THEN
    RAISE EXCEPTION 'File downloads are disabled by the administrator';
  END IF;
  RETURN (SELECT m->>'dataUrl' FROM public.config_list('live_learning_materials_v2') m
          WHERE m->>'id' = p_id LIMIT 1);
END $$;

CREATE TABLE IF NOT EXISTS public.quiz_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  quiz_id text NOT NULL,
  quiz_title text NOT NULL,
  score integer NOT NULL,
  total integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_quiz_attempts_user ON public.quiz_attempts(user_id, created_at DESC);
ALTER TABLE public.quiz_attempts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "quiz_attempts_read" ON public.quiz_attempts;
CREATE POLICY "quiz_attempts_read" ON public.quiz_attempts FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_super_admin());
GRANT SELECT ON public.quiz_attempts TO authenticated;

CREATE OR REPLACE FUNCTION public.submit_quiz(p_quiz_id text, p_answers jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q jsonb; v_score int; v_total int;
BEGIN
  IF NOT public.is_active_user() THEN RAISE EXCEPTION 'Account is not active'; END IF;
  SELECT x INTO q FROM public.config_list('live_learning_quizzes_v2') x
  WHERE x->>'id' = p_quiz_id AND x->>'isPublished' = 'true' LIMIT 1;
  IF q IS NULL THEN RAISE EXCEPTION 'Quiz is not available'; END IF;
  SELECT count(*) FILTER (WHERE p_answers->>(t.x->>'id') = t.x->>'correctIndex'), count(*)
    INTO v_score, v_total FROM jsonb_array_elements(q->'questions') AS t(x);
  INSERT INTO public.quiz_attempts (user_id, quiz_id, quiz_title, score, total)
  VALUES (auth.uid(), p_quiz_id, q->>'title', v_score, v_total);
  UPDATE public.client_directory SET completed_quizzes =
    (SELECT count(DISTINCT quiz_id) FROM public.quiz_attempts WHERE user_id = auth.uid())
  WHERE auth_user_id = auth.uid();
  RETURN jsonb_build_object('score', v_score, 'total', v_total);
END $$;

DO $$ DECLARE t text; BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH t IN ARRAY ARRAY['client_directory','chat_messages'] LOOP
      IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime'
                     AND schemaname='public' AND tablename=t) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
      END IF;
    END LOOP;
  END IF;
END $$;

COMMIT;

-- Result: review these. Only your own accounts should have non-student roles,
-- and no unfamiliar policy should appear on these tables.
SELECT 'role' AS kind, p.email AS item, r.role::text AS detail
FROM public.user_roles r JOIN public.profiles p ON p.id = r.user_id WHERE r.role::text <> 'student'
UNION ALL
SELECT 'policy', tablename || ': ' || policyname, cmd FROM pg_policies
WHERE schemaname='public' AND tablename IN ('profiles','user_roles','platform_config','chat_messages','client_directory')
ORDER BY 1, 2;
