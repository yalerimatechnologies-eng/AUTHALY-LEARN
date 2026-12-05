-- AUTHALY 009: notification centre. Additive and safe to run more than once. Requires 008.
BEGIN;

CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  tab text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON public.notifications(user_id, created_at DESC);
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notifications FROM anon, authenticated;
GRANT SELECT ON public.notifications TO authenticated;

-- Own rows only. Administrators need two-factor; students need an active account.
DROP POLICY IF EXISTS "notifications_read_own" ON public.notifications;
CREATE POLICY "notifications_read_own" ON public.notifications FOR SELECT TO authenticated
  USING (user_id = auth.uid() AND (public.is_super_admin()
    OR (public.is_active_user() AND NOT public.has_role(auth.uid(), 'super_admin'))));

CREATE OR REPLACE FUNCTION public.mark_notifications_read(p_id uuid DEFAULT NULL)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.notifications SET read_at = now()
  WHERE user_id = auth.uid() AND read_at IS NULL AND (p_id IS NULL OR id = p_id);
$$;

CREATE OR REPLACE FUNCTION public.notify_admins(p_title text, p_body text, p_tab text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.notifications (user_id, title, body, tab)
  SELECT DISTINCT user_id, p_title, p_body, p_tab FROM public.user_roles WHERE role::text = 'super_admin';
$$;

CREATE OR REPLACE FUNCTION public.notify_students(p_title text, p_body text, p_tab text, p_only text DEFAULT NULL)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.notifications (user_id, title, body, tab)
  SELECT p.id, p_title, p_body, p_tab FROM public.profiles p
  WHERE p.status::text = 'active' AND (p_only IS NULL OR p.id::text = p_only)
    AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = p.id AND r.role::text = 'student')
    AND NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = p.id AND r.role::text <> 'student');
$$;
REVOKE ALL ON FUNCTION public.notify_admins(text,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_students(text,text,text,text) FROM PUBLIC, anon, authenticated;

-- A notification failure must never block the message, publication or registration.
CREATE OR REPLACE FUNCTION public.trg_notify_chat()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE preview text;
BEGIN
  preview := CASE WHEN NEW.message_type = 'voice' THEN 'Voice message' ELSE left(COALESCE(NEW.text_content,''), 120) END;
  IF NEW.sender_role = 'client' THEN
    PERFORM public.notify_admins('New message from ' || left(NEW.sender_name, 60), preview, 'chat');
  ELSIF NEW.recipient_id = 'ALL_CLIENTS' THEN
    PERFORM public.notify_students('Message to all students', preview, 'chat');
  ELSE
    PERFORM public.notify_students('New message from your teacher', preview, 'chat', NEW.recipient_id);
  END IF;
  RETURN NULL;
EXCEPTION WHEN others THEN RAISE WARNING 'notify chat: %', SQLERRM; RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS notify_chat ON public.chat_messages;
CREATE TRIGGER notify_chat AFTER INSERT ON public.chat_messages
  FOR EACH ROW EXECUTE FUNCTION public.trg_notify_chat();

CREATE OR REPLACE FUNCTION public.json_items(v jsonb)
RETURNS SETOF jsonb LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  IF jsonb_typeof(v) = 'string' THEN v := (v #>> '{}')::jsonb; END IF;
  IF jsonb_typeof(v) = 'array' THEN RETURN QUERY SELECT jsonb_array_elements(v); END IF;
END $$;

CREATE OR REPLACE FUNCTION public.trg_notify_content()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n jsonb := to_jsonb(NEW); o jsonb; k text; item jsonb;
BEGIN
  IF TG_OP = 'UPDATE' THEN o := to_jsonb(OLD); END IF;
  k := COALESCE(n->>'key', n->>'config_key');
  IF k NOT IN ('live_learning_materials_v2','live_learning_quizzes_v2','live_announcements_v2') THEN RETURN NULL; END IF;
  FOR item IN
    SELECT x FROM public.json_items(COALESCE(n->'value', n->'config_value')) x
    WHERE (k <> 'live_learning_quizzes_v2' OR x->>'isPublished' = 'true')
      AND NOT EXISTS (SELECT 1 FROM public.json_items(COALESCE(o->'value', o->'config_value')) y
                      WHERE y->>'id' = x->>'id'
                        AND (k <> 'live_learning_quizzes_v2' OR y->>'isPublished' = 'true'))
  LOOP
    PERFORM public.notify_students(
      CASE k WHEN 'live_learning_materials_v2' THEN 'New learning material'
             WHEN 'live_learning_quizzes_v2' THEN 'New quiz published' ELSE 'New announcement' END,
      left(COALESCE(item->>'title',''), 120),
      CASE k WHEN 'live_learning_materials_v2' THEN 'lessons'
             WHEN 'live_learning_quizzes_v2' THEN 'quizzes' ELSE 'news' END);
  END LOOP;
  RETURN NULL;
EXCEPTION WHEN others THEN RAISE WARNING 'notify content: %', SQLERRM; RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS notify_content ON public.platform_config;
CREATE TRIGGER notify_content AFTER INSERT OR UPDATE ON public.platform_config
  FOR EACH ROW EXECUTE FUNCTION public.trg_notify_content();

CREATE OR REPLACE FUNCTION public.trg_notify_account()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_TABLE_NAME = 'user_roles' THEN
    IF NEW.role::text = 'student' THEN
      PERFORM public.notify_admins('New student registered',
        COALESCE((SELECT email FROM public.profiles WHERE id = NEW.user_id), ''), 'clients');
    END IF;
  ELSIF NEW.status::text IS DISTINCT FROM OLD.status::text AND NEW.status::text = 'active' THEN
    PERFORM public.notify_students('Your account is active again', '', 'profile', NEW.id::text);
  END IF;
  RETURN NULL;
EXCEPTION WHEN others THEN RAISE WARNING 'notify account: %', SQLERRM; RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS notify_new_student ON public.user_roles;
CREATE TRIGGER notify_new_student AFTER INSERT ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.trg_notify_account();
DROP TRIGGER IF EXISTS notify_status ON public.profiles;
CREATE TRIGGER notify_status AFTER UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.trg_notify_account();

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime'
                     AND schemaname='public' AND tablename='notifications') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
END $$;

COMMIT;
SELECT 'Notifications ready' AS result;
