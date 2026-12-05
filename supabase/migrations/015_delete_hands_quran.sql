-- AUTHALY 015: real deletion, notification history, raise hand and Quran Hub. Needs 014. Safe to re-run.
BEGIN;

-- Notification history: a person may delete their own rows.
CREATE OR REPLACE FUNCTION public.delete_notifications(p_id uuid DEFAULT NULL)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  DELETE FROM public.notifications
  WHERE user_id = auth.uid() AND (id = p_id OR (p_id IS NULL AND read_at IS NOT NULL));
$$;

-- Permanent deletion. Returns the voice file paths so the app can remove the files too.
CREATE OR REPLACE FUNCTION public.chat_delete_messages(p_ids uuid[])
RETURNS text[] LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_admin boolean := COALESCE(public.is_admin_aal2(), false); v_paths text[]; v_count int; v_times timestamptz[];
BEGIN
  IF NOT v_admin AND NOT COALESCE(public.is_active_user(), false) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  WITH gone AS (
    DELETE FROM public.chat_messages
    WHERE id = ANY(p_ids) AND (v_admin OR (sender_id::text = auth.uid()::text AND thread_id = auth.uid()::text))
    RETURNING media_storage_path, created_at)
  SELECT array_agg(media_storage_path) FILTER (WHERE media_storage_path IS NOT NULL), count(*), array_agg(created_at)
  INTO v_paths, v_count, v_times FROM gone;
  -- A message and its alert are written in one transaction, so their timestamps match.
  DELETE FROM public.notifications WHERE tab = 'chat' AND created_at = ANY(v_times);
  IF v_admin AND v_count > 0 THEN
    INSERT INTO public.audit_logs (actor_id, action, target_resource, payload)
    VALUES (auth.uid(), 'chat.messages.deleted', 'chat_messages', jsonb_build_object('count', v_count));
  END IF;
  RETURN COALESCE(v_paths, '{}');
END $$;

CREATE OR REPLACE FUNCTION public.chat_delete_threads(p_threads text[])
RETURNS text[] LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_paths text[]; v_count int; v_times timestamptz[];
BEGIN
  IF NOT COALESCE(public.is_admin_aal2(), false) THEN
    RAISE EXCEPTION 'Administrator verification required' USING ERRCODE = '42501';
  END IF;
  WITH gone AS (
    DELETE FROM public.chat_messages WHERE thread_id = ANY(p_threads) RETURNING media_storage_path, created_at)
  SELECT array_agg(media_storage_path) FILTER (WHERE media_storage_path IS NOT NULL), count(*), array_agg(created_at)
  INTO v_paths, v_count, v_times FROM gone;
  DELETE FROM public.notifications WHERE tab = 'chat' AND created_at = ANY(v_times);
  INSERT INTO public.audit_logs (actor_id, action, target_resource, payload)
  VALUES (auth.uid(), 'chat.threads.deleted', 'chat_messages',
          jsonb_build_object('threads', p_threads, 'count', v_count));
  RETURN COALESCE(v_paths, '{}');
END $$;

-- Admin removes any voice file; a student only a file they uploaded.
DROP POLICY IF EXISTS voice_notes_delete ON storage.objects;
CREATE POLICY voice_notes_delete ON storage.objects FOR DELETE TO authenticated USING (
  bucket_id = 'voice-notes' AND (public.is_admin_aal2()
    OR (public.is_active_user() AND owner_id = auth.uid()::text)));

-- Raise hand during a live class.
CREATE TABLE IF NOT EXISTS public.live_hands (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id uuid NOT NULL,
  name text NOT NULL,
  raised_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.live_hands ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.live_hands FROM anon, authenticated;

-- p_up: true raises, false lowers, null only asks. Returns whether my hand is up.
CREATE OR REPLACE FUNCTION public.live_hand(p_up boolean DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_session uuid;
BEGIN
  IF NOT COALESCE(public.is_active_user(), false) THEN RAISE EXCEPTION 'Account is not active'; END IF;
  SELECT session_id INTO v_session FROM public.live_session
   WHERE id = 1 AND is_live AND heartbeat_at > now() - interval '30 seconds';
  IF p_up IS FALSE THEN
    DELETE FROM public.live_hands WHERE user_id = auth.uid();
  ELSIF p_up AND v_session IS NOT NULL THEN
    INSERT INTO public.live_hands (user_id, session_id, name)
    SELECT p.id, v_session, COALESCE(NULLIF(p.full_name, ''), split_part(p.email, '@', 1))
      FROM public.profiles p WHERE p.id = auth.uid()
    ON CONFLICT (user_id) DO UPDATE SET session_id = v_session, name = EXCLUDED.name, raised_at = now();
  END IF;
  RETURN EXISTS (SELECT 1 FROM public.live_hands WHERE user_id = auth.uid() AND session_id = v_session);
END $$;

CREATE OR REPLACE FUNCTION public.live_hands_list()
RETURNS TABLE (user_id uuid, name text, raised_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT h.user_id, h.name, h.raised_at FROM public.live_hands h
  JOIN public.live_session s ON s.id = 1 AND s.is_live AND s.session_id = h.session_id
  WHERE public.is_admin_aal2() ORDER BY h.raised_at;
$$;

CREATE OR REPLACE FUNCTION public.live_lower_hand(p_user uuid DEFAULT NULL)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  DELETE FROM public.live_hands WHERE public.is_admin_aal2() AND (p_user IS NULL OR user_id = p_user);
$$;

-- Quran Hub: students send recitations to a chosen teacher.
CREATE TABLE IF NOT EXISTS public.recitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  student_name text NOT NULL DEFAULT '',
  teacher_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  page int NOT NULL CHECK (page BETWEEN 1 AND 604),
  audio_path text NOT NULL,
  duration_seconds int NOT NULL DEFAULT 0,
  feedback text CHECK (length(feedback) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz);
CREATE INDEX IF NOT EXISTS idx_recitations_student ON public.recitations(student_id, created_at DESC);
ALTER TABLE public.recitations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.recitations FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.recitations TO authenticated;
GRANT UPDATE (feedback, reviewed_at) ON public.recitations TO authenticated;

CREATE OR REPLACE FUNCTION public.quran_teachers()
RETURNS TABLE (id uuid, name text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT DISTINCT p.id, COALESCE(NULLIF(p.full_name, ''), split_part(p.email, '@', 1))
  FROM public.profiles p JOIN public.user_roles r ON r.user_id = p.id AND r.role::text = 'super_admin'
  WHERE public.is_active_user() OR public.is_admin_aal2();
$$;

DROP POLICY IF EXISTS recitations_read ON public.recitations;
CREATE POLICY recitations_read ON public.recitations FOR SELECT TO authenticated
  USING (public.is_admin_aal2() OR (public.is_active_user() AND student_id = auth.uid()));
DROP POLICY IF EXISTS recitations_add ON public.recitations;
CREATE POLICY recitations_add ON public.recitations FOR INSERT TO authenticated WITH CHECK (
  public.is_active_user() AND public.has_role(auth.uid(), 'student') AND student_id = auth.uid()
  AND feedback IS NULL AND reviewed_at IS NULL AND audio_path LIKE auth.uid()::text || '/%'
  AND teacher_id IN (SELECT t.id FROM public.quran_teachers() t));
DROP POLICY IF EXISTS recitations_review ON public.recitations;
CREATE POLICY recitations_review ON public.recitations FOR UPDATE TO authenticated
  USING (public.is_admin_aal2()) WITH CHECK (public.is_admin_aal2());
DROP POLICY IF EXISTS recitations_remove ON public.recitations;
CREATE POLICY recitations_remove ON public.recitations FOR DELETE TO authenticated
  USING (public.is_admin_aal2() OR (public.is_active_user() AND student_id = auth.uid()));

CREATE OR REPLACE FUNCTION public.trg_recitations()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT COALESCE(NULLIF(full_name, ''), split_part(email, '@', 1)) INTO NEW.student_name
      FROM public.profiles WHERE id = NEW.student_id;
    NEW.student_name := COALESCE(NEW.student_name, 'Student');
    INSERT INTO public.notifications (user_id, title, body, tab)
    VALUES (NEW.teacher_id, 'New Quran recitation', NEW.student_name || ', page ' || NEW.page, 'quran');
  ELSIF NEW.feedback IS DISTINCT FROM OLD.feedback AND NEW.feedback IS NOT NULL THEN
    INSERT INTO public.notifications (user_id, title, body, tab)
    VALUES (NEW.student_id, 'Your teacher replied', 'Quran page ' || NEW.page, 'quran');
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_recitations ON public.recitations;
CREATE TRIGGER trg_recitations BEFORE INSERT OR UPDATE ON public.recitations
  FOR EACH ROW EXECUTE FUNCTION public.trg_recitations();

REVOKE ALL ON FUNCTION public.delete_notifications(uuid), public.chat_delete_messages(uuid[]),
  public.chat_delete_threads(text[]), public.live_hand(boolean), public.live_hands_list(),
  public.live_lower_hand(uuid), public.quran_teachers() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_notifications(uuid), public.chat_delete_messages(uuid[]),
  public.chat_delete_threads(text[]), public.live_hand(boolean), public.live_hands_list(),
  public.live_lower_hand(uuid), public.quran_teachers() TO authenticated;
COMMIT;
SELECT 'Authaly database is ready (version 15)' AS result;
