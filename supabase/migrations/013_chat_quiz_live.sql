-- AUTHALY 013: secure chat upgrade, targeted quizzes and live audio signalling.
-- Needs 008-012. Safe to run more than once. No user data is deleted.
-- Replaces 008_stage1 (whose sign-up trigger broke registration on some databases).
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_id uuid, actor_email text, action text NOT NULL,
  target_resource text NOT NULL, target_id text, payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

BEGIN;

-- 0. Preconditions --------------------------------------------------------
DO $$
DECLARE
  missing text;
  bad_cols text;
BEGIN
  SELECT string_agg(t, ', ') INTO missing
  FROM unnest(ARRAY['profiles','user_roles','audit_logs','chat_messages','client_directory']) AS t
  WHERE to_regclass('public.' || t) IS NULL;
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'Missing tables: %. Apply earlier migrations first.', missing;
  END IF;

  SELECT string_agg(c, ', ') INTO bad_cols
  FROM unnest(ARRAY['id','sender_id','sender_name','sender_role','recipient_id','message_type',
                    'text_content','media_storage_path','duration_seconds','created_at']) AS c
  WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='chat_messages' AND column_name=c);
  IF bad_cols IS NOT NULL THEN
    RAISE EXCEPTION 'chat_messages is missing columns: %. Live schema differs from 005; inspect it first.', bad_cols;
  END IF;

  IF (SELECT data_type FROM information_schema.columns
      WHERE table_schema='public' AND table_name='chat_messages' AND column_name='id') <> 'uuid' THEN
    RAISE EXCEPTION 'chat_messages.id is not uuid; stopping.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE role = 'super_admin') THEN
    RAISE EXCEPTION 'No super_admin exists; stopping to avoid locking everyone out.';
  END IF;
END $$;

-- 1. Helper functions -----------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_admin_aal2()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_super_admin() AND COALESCE(auth.jwt() ->> 'aal', '') = 'aal2';
$$;

CREATE OR REPLACE FUNCTION public.is_active_user()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND status = 'active');
$$;

REVOKE ALL ON FUNCTION public.is_admin_aal2() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_active_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin_aal2() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_user() TO authenticated;

-- 2. chat_messages: new columns, backfill, indexes -------------------------
ALTER TABLE public.chat_messages
  ADD COLUMN IF NOT EXISTS thread_id   text,
  ADD COLUMN IF NOT EXISTS sender_uid  uuid,
  ADD COLUMN IF NOT EXISTS reply_to_id uuid,
  ADD COLUMN IF NOT EXISTS read_at     timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_at  timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by  uuid;

UPDATE public.chat_messages
SET thread_id = CASE
      WHEN recipient_id IN ('ALL_CLIENTS','broadcast') THEN 'ALL_CLIENTS'
      WHEN sender_role = 'client' THEN sender_id
      ELSE recipient_id END
WHERE thread_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_chat_messages_thread_created
  ON public.chat_messages (thread_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_messages_unread
  ON public.chat_messages (thread_id) WHERE read_at IS NULL AND deleted_at IS NULL;

-- 3. Chat on/off switch enforced on the server ------------------------------
CREATE TABLE IF NOT EXISTS public.chat_settings (
  id         int PRIMARY KEY CHECK (id = 1),
  is_enabled boolean NOT NULL DEFAULT true,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.chat_settings (id, is_enabled) VALUES (1, true) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.chat_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS chat_settings_read ON public.chat_settings;
CREATE POLICY chat_settings_read ON public.chat_settings FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS chat_settings_admin_update ON public.chat_settings;
CREATE POLICY chat_settings_admin_update ON public.chat_settings FOR UPDATE TO authenticated
  USING (public.is_admin_aal2()) WITH CHECK (public.is_admin_aal2());

-- 4. Server-authoritative insert trigger -------------------------------------
CREATE OR REPLACE FUNCTION public.chat_messages_before_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid     uuid := auth.uid();
  v_name    text;
  v_enabled boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_uid AND status = 'active') THEN
    RAISE EXCEPTION 'Account is not active' USING ERRCODE = '42501';
  END IF;
  IF NEW.message_type NOT IN ('text','voice') THEN
    RAISE EXCEPTION 'Unsupported message type' USING ERRCODE = '22023';
  END IF;

  NEW.sender_uid := v_uid;
  NEW.read_at := NULL;
  NEW.deleted_at := NULL;
  NEW.deleted_by := NULL;

  IF public.is_admin_aal2() THEN
    NEW.sender_id := 'admin-governance-node';
    NEW.sender_name := 'Super Administrator';
    NEW.sender_role := 'super_admin';
    IF NEW.recipient_id IN ('ALL_CLIENTS','broadcast') THEN
      NEW.recipient_id := 'ALL_CLIENTS';
      NEW.thread_id := 'ALL_CLIENTS';
    ELSE
      IF NOT EXISTS (SELECT 1 FROM public.user_roles
                     WHERE user_id::text = NEW.recipient_id AND role = 'student') THEN
        RAISE EXCEPTION 'Recipient is not a registered student' USING ERRCODE = '22023';
      END IF;
      NEW.thread_id := NEW.recipient_id;
    END IF;
  ELSE
    IF NOT public.has_role(v_uid, 'student') THEN
      RAISE EXCEPTION 'Only students or the verified Super Administrator may send messages'
        USING ERRCODE = '42501';
    END IF;
    SELECT is_enabled INTO v_enabled FROM public.chat_settings WHERE id = 1;
    IF COALESCE(v_enabled, true) = false THEN
      RAISE EXCEPTION 'Chat is currently disabled by the administrator' USING ERRCODE = '42501';
    END IF;
    SELECT COALESCE(NULLIF(full_name, ''), split_part(email, '@', 1)) INTO v_name
      FROM public.profiles WHERE id = v_uid;
    NEW.sender_id := v_uid::text;
    NEW.sender_name := COALESCE(v_name, 'Student');
    NEW.sender_role := 'client';
    NEW.recipient_id := 'admin-governance-node';
    NEW.thread_id := v_uid::text;
  END IF;

  IF NEW.message_type = 'text' THEN
    IF NEW.text_content IS NULL OR length(btrim(NEW.text_content)) = 0
       OR length(NEW.text_content) > 4000 THEN
      RAISE EXCEPTION 'Text messages must be 1-4000 characters' USING ERRCODE = '22023';
    END IF;
  ELSE
    IF NEW.media_storage_path IS NULL
       OR NEW.media_storage_path LIKE 'data:%'
       OR NEW.media_storage_path NOT LIKE NEW.thread_id || '/%' THEN
      RAISE EXCEPTION 'Voice messages must reference a Storage object inside the thread folder'
        USING ERRCODE = '22023';
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_chat_messages_before_insert ON public.chat_messages;
CREATE TRIGGER trg_chat_messages_before_insert
  BEFORE INSERT ON public.chat_messages
  FOR EACH ROW EXECUTE FUNCTION public.chat_messages_before_insert();

-- 5. RLS: replace permissive policies (names unknown on live DB -> loop) -----
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT policyname, tablename FROM pg_policies
           WHERE schemaname = 'public' AND tablename IN ('chat_messages','client_directory')
  LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', r.policyname, r.tablename);
  END LOOP;
END $$;

ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_directory ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.chat_messages, public.client_directory, public.chat_settings FROM anon;

CREATE POLICY chat_select ON public.chat_messages FOR SELECT TO authenticated USING (
  public.is_admin_aal2()
  OR (deleted_at IS NULL
      AND public.is_active_user()
      AND public.has_role(auth.uid(), 'student')
      AND thread_id IN (auth.uid()::text, 'ALL_CLIENTS'))
);
CREATE POLICY chat_insert ON public.chat_messages FOR INSERT TO authenticated
  WITH CHECK (sender_uid = auth.uid());
-- No UPDATE/DELETE policies: changes only through the audited functions below.

CREATE POLICY directory_admin_all ON public.client_directory FOR ALL TO authenticated
  USING (public.is_admin_aal2()) WITH CHECK (public.is_admin_aal2());

-- 6. Read receipts, unread counts, moderation (audited) ----------------------
CREATE OR REPLACE FUNCTION public.chat_mark_thread_read(p_thread text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n integer := 0;
BEGIN
  IF public.is_admin_aal2() THEN
    UPDATE public.chat_messages SET read_at = now()
      WHERE thread_id = p_thread AND sender_role = 'client' AND read_at IS NULL;
    GET DIAGNOSTICS n = ROW_COUNT;
  ELSIF public.is_active_user() AND public.has_role(auth.uid(), 'student')
        AND p_thread = auth.uid()::text THEN
    UPDATE public.chat_messages SET read_at = now()
      WHERE thread_id = p_thread AND sender_role = 'super_admin' AND read_at IS NULL;
    GET DIAGNOSTICS n = ROW_COUNT;
  END IF;
  RETURN n;
END $$;

CREATE OR REPLACE FUNCTION public.chat_unread_counts()
RETURNS TABLE (thread text, unread bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.is_admin_aal2() THEN
    RETURN QUERY SELECT m.thread_id, count(*) FROM public.chat_messages m
      WHERE m.sender_role = 'client' AND m.read_at IS NULL AND m.deleted_at IS NULL
      GROUP BY m.thread_id;
  ELSIF public.is_active_user() AND public.has_role(auth.uid(), 'student') THEN
    RETURN QUERY SELECT m.thread_id, count(*) FROM public.chat_messages m
      WHERE m.thread_id = auth.uid()::text AND m.sender_role = 'super_admin'
        AND m.read_at IS NULL AND m.deleted_at IS NULL
      GROUP BY m.thread_id;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.chat_moderate_message(p_id uuid, p_reason text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_thread text;
BEGIN
  IF NOT public.is_admin_aal2() THEN
    RAISE EXCEPTION 'Administrator verification required' USING ERRCODE = '42501';
  END IF;
  UPDATE public.chat_messages SET deleted_at = now(), deleted_by = auth.uid()
    WHERE id = p_id AND deleted_at IS NULL RETURNING thread_id INTO v_thread;
  IF v_thread IS NULL THEN
    RAISE EXCEPTION 'Message not found or already hidden' USING ERRCODE = 'P0002';
  END IF;
  INSERT INTO public.audit_logs (actor_id, actor_email, action, target_resource, target_id, payload)
  SELECT auth.uid(), u.email, 'chat.message.hidden', 'chat_messages', p_id::text,
         jsonb_build_object('thread', v_thread, 'reason', p_reason, 'reversible', true)
  FROM auth.users u WHERE u.id = auth.uid();
END $$;

CREATE OR REPLACE FUNCTION public.chat_set_enabled(p_enabled boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin_aal2() THEN
    RAISE EXCEPTION 'Administrator verification required' USING ERRCODE = '42501';
  END IF;
  UPDATE public.chat_settings SET is_enabled = p_enabled, updated_by = auth.uid(), updated_at = now()
    WHERE id = 1;
  INSERT INTO public.audit_logs (actor_id, action, target_resource, target_id, payload)
  VALUES (auth.uid(), 'chat.availability.changed', 'chat_settings', '1',
          jsonb_build_object('enabled', p_enabled));
END $$;

REVOKE ALL ON FUNCTION public.chat_mark_thread_read(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.chat_unread_counts() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.chat_moderate_message(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.chat_set_enabled(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_mark_thread_read(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.chat_unread_counts() TO authenticated;
GRANT EXECUTE ON FUNCTION public.chat_moderate_message(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.chat_set_enabled(boolean) TO authenticated;

-- 7. Profiles: students must not change their own status/email/metadata ------
CREATE OR REPLACE FUNCTION public.profiles_guard_update()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF (NEW.status IS DISTINCT FROM OLD.status
      OR NEW.email IS DISTINCT FROM OLD.email
      OR NEW.metadata IS DISTINCT FROM OLD.metadata)
     AND NOT public.is_admin_aal2()
     AND current_user NOT IN ('postgres','supabase_admin','service_role') THEN
    RAISE EXCEPTION 'Only a verified administrator can change status, email or metadata'
      USING ERRCODE = '42501';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_profiles_guard_update ON public.profiles;
CREATE TRIGGER trg_profiles_guard_update
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profiles_guard_update();

CREATE OR REPLACE FUNCTION public.profiles_audit_status()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.audit_logs (actor_id, action, target_resource, target_id, payload)
    VALUES (auth.uid(), 'account.status.changed', 'profiles', NEW.id::text,
            jsonb_build_object('from', OLD.status::text, 'to', NEW.status::text));
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_profiles_audit_status ON public.profiles;
CREATE TRIGGER trg_profiles_audit_status
  AFTER UPDATE OF status ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profiles_audit_status();

-- Presence heartbeat (students update only their own row) + admin stats
CREATE OR REPLACE FUNCTION public.client_heartbeat(p_online boolean DEFAULT true)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.client_directory SET is_online = p_online, last_seen_at = now()
   WHERE auth_user_id = auth.uid() AND public.is_active_user();
$$;

CREATE OR REPLACE FUNCTION public.admin_student_stats()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin_aal2() THEN
    RAISE EXCEPTION 'Administrator verification required' USING ERRCODE = '42501';
  END IF;
  RETURN (SELECT jsonb_build_object(
    'total',     count(*),
    'active',    count(*) FILTER (WHERE p.status = 'active'),
    'suspended', count(*) FILTER (WHERE p.status = 'suspended'),
    'pending',   count(*) FILTER (WHERE p.status = 'pending'))
  FROM public.client_directory d LEFT JOIN public.profiles p ON p.id = d.auth_user_id);
END $$;

REVOKE ALL ON FUNCTION public.client_heartbeat(boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_student_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.client_heartbeat(boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_student_stats() TO authenticated;

-- 10. Private Storage bucket for voice notes (<= 15 MB ~ 2 h at 16 kbps) -------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('voice-notes', 'voice-notes', false, 15728640,
        ARRAY['audio/webm','audio/ogg','audio/mp4','audio/mpeg','audio/aac'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 15728640,
  allowed_mime_types = ARRAY['audio/webm','audio/ogg','audio/mp4','audio/mpeg','audio/aac'];

DROP POLICY IF EXISTS voice_notes_select ON storage.objects;
CREATE POLICY voice_notes_select ON storage.objects FOR SELECT TO authenticated USING (
  bucket_id = 'voice-notes' AND (
    public.is_admin_aal2()
    OR (public.is_active_user() AND public.has_role(auth.uid(), 'student')
        AND (storage.foldername(name))[1] IN (auth.uid()::text, 'ALL_CLIENTS'))));

DROP POLICY IF EXISTS voice_notes_insert ON storage.objects;
CREATE POLICY voice_notes_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (
  bucket_id = 'voice-notes' AND (
    public.is_admin_aal2()
    OR (public.is_active_user() AND public.has_role(auth.uid(), 'student')
        AND (storage.foldername(name))[1] = auth.uid()::text)));

-- 11. Realtime publication ----------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['chat_messages','client_directory','chat_settings'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables
                   WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;

COMMIT;

BEGIN;
-- Quizzes: an empty audience means every student.
CREATE OR REPLACE FUNCTION public.quiz_for_me(q jsonb)
RETURNS boolean LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT CASE WHEN jsonb_typeof(q->'audience') IS DISTINCT FROM 'array' THEN true
              WHEN jsonb_array_length(q->'audience') = 0 THEN true
              ELSE (q->'audience') ? auth.uid()::text END;
$$;

CREATE OR REPLACE FUNCTION public.learner_content()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_active_user() THEN RAISE EXCEPTION 'Account is not active'; END IF;
  RETURN jsonb_build_object(
    'materials', (SELECT COALESCE(jsonb_agg((m - 'dataUrl') || jsonb_build_object('hasFile', m ? 'dataUrl')), '[]')
                  FROM public.config_list('live_learning_materials_v2') m),
    'announcements', (SELECT COALESCE(jsonb_agg(a - 'authorEmail'), '[]')
                  FROM public.config_list('live_announcements_v2') a),
    'quizzes', (SELECT COALESCE(jsonb_agg((q - 'questions' - 'audience') || jsonb_build_object('questions',
                    (SELECT COALESCE(jsonb_agg(x - 'correctIndex' ORDER BY n), '[]')
                     FROM jsonb_array_elements(q->'questions') WITH ORDINALITY AS t(x,n)))), '[]')
                  FROM public.config_list('live_learning_quizzes_v2') q
                  WHERE q->>'isPublished' = 'true' AND public.quiz_for_me(q)));
END $$;

CREATE OR REPLACE FUNCTION public.open_quiz(p_quiz_id text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE q jsonb;
BEGIN
  IF NOT public.is_active_user() THEN RAISE EXCEPTION 'Account is not active'; END IF;
  SELECT x INTO q FROM public.config_list('live_learning_quizzes_v2') x
  WHERE x->>'id' = p_quiz_id AND x->>'isPublished' = 'true' AND public.quiz_for_me(x) LIMIT 1;
  IF q IS NULL THEN RAISE EXCEPTION 'Quiz is not available'; END IF;
  IF now() < NULLIF(q->>'opensAt','')::timestamptz THEN RAISE EXCEPTION 'Quiz is not open yet'; END IF;
  RETURN q;
END $$;
REVOKE ALL ON FUNCTION public.open_quiz(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.trg_notify_content()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n jsonb := to_jsonb(NEW); o jsonb; k text; item jsonb; title text; tab text; only_id text;
BEGIN
  IF TG_OP = 'UPDATE' THEN o := to_jsonb(OLD); END IF;
  k := COALESCE(n->>'key', n->>'config_key');
  IF k NOT IN ('live_learning_materials_v2','live_learning_quizzes_v2','live_announcements_v2') THEN RETURN NULL; END IF;
  title := CASE k WHEN 'live_learning_materials_v2' THEN 'New learning material'
                  WHEN 'live_learning_quizzes_v2' THEN 'New quiz published' ELSE 'New announcement' END;
  tab := CASE k WHEN 'live_learning_materials_v2' THEN 'lessons'
                WHEN 'live_learning_quizzes_v2' THEN 'quizzes' ELSE 'news' END;
  FOR item IN
    SELECT x FROM public.json_items(COALESCE(n->'value', n->'config_value')) x
    WHERE (k <> 'live_learning_quizzes_v2' OR x->>'isPublished' = 'true')
      AND NOT EXISTS (SELECT 1 FROM public.json_items(COALESCE(o->'value', o->'config_value')) y
                      WHERE y->>'id' = x->>'id'
                        AND (k <> 'live_learning_quizzes_v2' OR y->>'isPublished' = 'true'))
  LOOP
    IF jsonb_typeof(item->'audience') = 'array' AND jsonb_array_length(item->'audience') > 0 THEN
      FOR only_id IN SELECT jsonb_array_elements_text(item->'audience') LOOP
        PERFORM public.notify_students(title, left(COALESCE(item->>'title',''), 120), tab, only_id);
      END LOOP;
    ELSE
      PERFORM public.notify_students(title, left(COALESCE(item->>'title',''), 120), tab);
    END IF;
  END LOOP;
  RETURN NULL;
EXCEPTION WHEN others THEN RAISE WARNING 'notify content: %', SQLERRM; RETURN NULL;
END $$;

-- Live audio: only signalling passes through the database; audio goes device to device.
CREATE TABLE IF NOT EXISTS public.live_session (
  id int PRIMARY KEY CHECK (id = 1), session_id uuid NOT NULL,
  is_live boolean NOT NULL DEFAULT false, heartbeat_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.live_session ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.live_session FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.live_signals (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id uuid NOT NULL, student_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('join','offer','answer')),
  sdp text CHECK (length(sdp) <= 20000),
  created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS idx_live_signals_session ON public.live_signals(session_id, id);
ALTER TABLE public.live_signals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.live_signals FROM anon, authenticated;
GRANT SELECT, INSERT ON public.live_signals TO authenticated;
DROP POLICY IF EXISTS live_signals_read ON public.live_signals;
CREATE POLICY live_signals_read ON public.live_signals FOR SELECT TO authenticated
  USING (public.is_super_admin() OR (public.is_active_user() AND student_id = auth.uid()));
DROP POLICY IF EXISTS live_signals_write ON public.live_signals;
CREATE POLICY live_signals_write ON public.live_signals FOR INSERT TO authenticated WITH CHECK (
  (public.is_super_admin() AND kind = 'offer')
  OR (public.is_active_user() AND student_id = auth.uid() AND kind IN ('join','answer')));

CREATE OR REPLACE FUNCTION public.live_start()
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v uuid := gen_random_uuid();
BEGIN
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'Administrator verification required'; END IF;
  INSERT INTO public.live_session (id, session_id, is_live, heartbeat_at) VALUES (1, v, true, now())
  ON CONFLICT (id) DO UPDATE SET session_id = v, is_live = true, heartbeat_at = now();
  PERFORM public.notify_students('Live class started', 'Open the Live tab to listen', 'live');
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.live_ping(p_live boolean DEFAULT true)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'Administrator verification required'; END IF;
  UPDATE public.live_session SET is_live = p_live, heartbeat_at = now() WHERE id = 1;
END $$;

CREATE OR REPLACE FUNCTION public.live_status()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT jsonb_build_object('live', true, 'sessionId', session_id) FROM public.live_session
    WHERE id = 1 AND is_live AND heartbeat_at > now() - interval '30 seconds'
      AND (public.is_super_admin() OR public.is_active_user())), jsonb_build_object('live', false));
$$;
REVOKE ALL ON FUNCTION public.live_start(), public.live_ping(boolean), public.live_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.live_start(), public.live_ping(boolean), public.live_status() TO authenticated;
COMMIT;
SELECT 'Authaly chat, quizzes, notifications and live audio are ready' AS result;
