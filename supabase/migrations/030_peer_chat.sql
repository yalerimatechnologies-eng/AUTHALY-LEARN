-- AUTHALY 030: student-to-student chat and group chat, all switchable by the administrator. Additive. Safe to re-run. Deletes nothing.
-- Needs 019 (class groups), 008 (profiles, client_directory) and is_admin_aal2().
BEGIN;

CREATE TABLE IF NOT EXISTS public.peer_settings (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  dm_enabled boolean NOT NULL DEFAULT true,
  group_enabled boolean NOT NULL DEFAULT true,
  screen_share_students boolean NOT NULL DEFAULT false);
INSERT INTO public.peer_settings (id) VALUES (1) ON CONFLICT DO NOTHING;
ALTER TABLE public.peer_settings ADD COLUMN IF NOT EXISTS screen_share_students boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.peer_blocks (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  blocked_by uuid, created_at timestamptz NOT NULL DEFAULT now());

ALTER TABLE public.class_groups ADD COLUMN IF NOT EXISTS chat_enabled boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS public.peer_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('dm', 'group')),
  user_a uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  user_b uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  group_id uuid REFERENCES public.class_groups(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'dm' AND user_a IS NOT NULL AND user_b IS NOT NULL AND user_a < user_b AND group_id IS NULL)
      OR (kind = 'group' AND group_id IS NOT NULL AND user_a IS NULL AND user_b IS NULL)));
CREATE UNIQUE INDEX IF NOT EXISTS uq_peer_dm ON public.peer_threads (user_a, user_b) WHERE kind = 'dm';
CREATE UNIQUE INDEX IF NOT EXISTS uq_peer_group ON public.peer_threads (group_id) WHERE kind = 'group';

CREATE TABLE IF NOT EXISTS public.peer_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES public.peer_threads(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 2000),
  client_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz);
CREATE INDEX IF NOT EXISTS idx_peer_messages_thread ON public.peer_messages (thread_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_peer_messages_client ON public.peer_messages (sender_id, client_id) WHERE client_id IS NOT NULL;

ALTER TABLE public.peer_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.peer_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.peer_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.peer_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.peer_settings, public.peer_blocks, public.peer_threads, public.peer_messages FROM anon, authenticated;

-- Is this person allowed to use peer chat right now (student, active, not blocked)?
CREATE OR REPLACE FUNCTION public.peer_can_chat(p_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = p_user AND p.status = 'active')
     AND NOT EXISTS (SELECT 1 FROM public.peer_blocks b WHERE b.user_id = p_user);
$$;

-- What the student screen needs to know: which parts are open.
CREATE OR REPLACE FUNCTION public.peer_status()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'dm', s.dm_enabled AND public.peer_can_chat(auth.uid()),
    'group', s.group_enabled AND public.peer_can_chat(auth.uid()),
    'blocked', EXISTS (SELECT 1 FROM public.peer_blocks b WHERE b.user_id = auth.uid()),
    'screenShare', s.screen_share_students)
  FROM public.peer_settings s WHERE s.id = 1 AND auth.uid() IS NOT NULL;
$$;

-- Classmates a student can pick: names only.
CREATE OR REPLACE FUNCTION public.peer_directory()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN public.peer_can_chat(auth.uid()) THEN COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id', c.auth_user_id, 'name', c.full_name) ORDER BY c.full_name)
    FROM public.client_directory c
    WHERE c.auth_user_id IS NOT NULL AND c.auth_user_id <> auth.uid() AND public.peer_can_chat(c.auth_user_id)
      AND NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = c.auth_user_id AND r.role::text IN ('super_admin','owner'))), '[]'::jsonb)
  ELSE '[]'::jsonb END;
$$;

CREATE OR REPLACE FUNCTION public.peer_open_dm(p_other uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a uuid; b uuid; tid uuid;
BEGIN
  IF NOT (SELECT dm_enabled FROM public.peer_settings WHERE id = 1) THEN RAISE EXCEPTION 'Chatting between students is switched off by the administrator'; END IF;
  IF NOT public.peer_can_chat(auth.uid()) THEN RAISE EXCEPTION 'You cannot use student chat right now'; END IF;
  IF p_other IS NULL OR p_other = auth.uid() THEN RAISE EXCEPTION 'Pick another student'; END IF;
  IF NOT public.peer_can_chat(p_other) THEN RAISE EXCEPTION 'That student cannot be reached right now'; END IF;
  a := LEAST(auth.uid(), p_other); b := GREATEST(auth.uid(), p_other);
  SELECT id INTO tid FROM public.peer_threads WHERE kind = 'dm' AND user_a = a AND user_b = b;
  IF tid IS NULL THEN INSERT INTO public.peer_threads (kind, user_a, user_b) VALUES ('dm', a, b) ON CONFLICT DO NOTHING RETURNING id INTO tid; END IF;
  IF tid IS NULL THEN SELECT id INTO tid FROM public.peer_threads WHERE kind = 'dm' AND user_a = a AND user_b = b; END IF;
  RETURN tid;
END $$;

CREATE OR REPLACE FUNCTION public.peer_open_group(p_group uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE tid uuid;
BEGIN
  IF NOT (SELECT group_enabled FROM public.peer_settings WHERE id = 1) THEN RAISE EXCEPTION 'Group chat is switched off by the administrator'; END IF;
  IF NOT public.peer_can_chat(auth.uid()) THEN RAISE EXCEPTION 'You cannot use group chat right now'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.class_group_members m WHERE m.group_id = p_group AND m.user_id = auth.uid()) THEN RAISE EXCEPTION 'You are not in this group'; END IF;
  IF NOT (SELECT chat_enabled FROM public.class_groups WHERE id = p_group) THEN RAISE EXCEPTION 'Chat is switched off for this group'; END IF;
  SELECT id INTO tid FROM public.peer_threads WHERE kind = 'group' AND group_id = p_group;
  IF tid IS NULL THEN INSERT INTO public.peer_threads (kind, group_id) VALUES ('group', p_group) ON CONFLICT DO NOTHING RETURNING id INTO tid; END IF;
  IF tid IS NULL THEN SELECT id INTO tid FROM public.peer_threads WHERE kind = 'group' AND group_id = p_group; END IF;
  RETURN tid;
END $$;

-- May this person read/write this thread right now?
CREATE OR REPLACE FUNCTION public.peer_thread_ok(p_thread uuid, p_write boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT CASE t.kind
      WHEN 'dm' THEN (auth.uid() IN (t.user_a, t.user_b)) AND (NOT p_write OR (s.dm_enabled AND public.peer_can_chat(t.user_a) AND public.peer_can_chat(t.user_b)))
      ELSE EXISTS (SELECT 1 FROM public.class_group_members m WHERE m.group_id = t.group_id AND m.user_id = auth.uid())
           AND (NOT p_write OR (s.group_enabled AND (SELECT g.chat_enabled FROM public.class_groups g WHERE g.id = t.group_id)))
      END
    FROM public.peer_threads t, public.peer_settings s WHERE t.id = p_thread AND s.id = 1)
    AND public.peer_can_chat(auth.uid()), false);
$$;

CREATE OR REPLACE FUNCTION public.peer_send(p_thread uuid, p_body text, p_client_id text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m public.peer_messages;
BEGIN
  IF NOT public.peer_thread_ok(p_thread, true) THEN RAISE EXCEPTION 'This chat is closed right now'; END IF;
  IF (SELECT count(*) FROM public.peer_messages WHERE sender_id = auth.uid() AND created_at > now() - interval '10 seconds') >= 8 THEN RAISE EXCEPTION 'Slow down a little'; END IF;
  INSERT INTO public.peer_messages (thread_id, sender_id, body, client_id) VALUES (p_thread, auth.uid(), btrim(p_body), p_client_id)
  ON CONFLICT (sender_id, client_id) WHERE client_id IS NOT NULL DO UPDATE SET client_id = EXCLUDED.client_id RETURNING * INTO m;
  RETURN jsonb_build_object('id', m.id, 'threadId', m.thread_id, 'senderId', m.sender_id, 'body', m.body, 'createdAt', m.created_at, 'clientId', m.client_id);
END $$;

CREATE OR REPLACE FUNCTION public.peer_messages_get(p_thread uuid, p_limit int DEFAULT 60)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN public.peer_thread_ok(p_thread, false) THEN COALESCE((
    SELECT jsonb_agg(x ORDER BY x.created_at) FROM (
      SELECT m.id, m.thread_id AS "threadId", m.sender_id AS "senderId", m.body, m.created_at, m.client_id AS "clientId",
        (SELECT c.full_name FROM public.client_directory c WHERE c.auth_user_id = m.sender_id) AS "senderName"
      FROM public.peer_messages m WHERE m.thread_id = p_thread AND m.deleted_at IS NULL
      ORDER BY m.created_at DESC LIMIT LEAST(GREATEST(p_limit, 1), 200)) x), '[]'::jsonb)
  ELSE '[]'::jsonb END;
$$;

-- The student's own conversations, newest first.
CREATE OR REPLACE FUNCTION public.peer_threads_mine()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(r ORDER BY r."lastAt" DESC NULLS LAST), '[]'::jsonb) FROM (
    SELECT t.id, t.kind,
      CASE WHEN t.kind = 'dm' THEN (SELECT c.full_name FROM public.client_directory c WHERE c.auth_user_id = CASE WHEN t.user_a = auth.uid() THEN t.user_b ELSE t.user_a END)
           ELSE (SELECT g.name FROM public.class_groups g WHERE g.id = t.group_id) END AS name,
      CASE WHEN t.kind = 'dm' THEN CASE WHEN t.user_a = auth.uid() THEN t.user_b ELSE t.user_a END END AS "otherId",
      t.group_id AS "groupId",
      (SELECT left(m.body, 80) FROM public.peer_messages m WHERE m.thread_id = t.id AND m.deleted_at IS NULL ORDER BY m.created_at DESC LIMIT 1) AS last,
      (SELECT max(m.created_at) FROM public.peer_messages m WHERE m.thread_id = t.id AND m.deleted_at IS NULL) AS "lastAt"
    FROM public.peer_threads t
    WHERE public.peer_can_chat(auth.uid()) AND (t.user_a = auth.uid() OR t.user_b = auth.uid()
       OR EXISTS (SELECT 1 FROM public.class_group_members m WHERE m.group_id = t.group_id AND m.user_id = auth.uid()))) r;
$$;

-- Groups the student is in, with whether their chat is open.
CREATE OR REPLACE FUNCTION public.peer_groups_mine()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'color', g.color, 'open', g.chat_enabled,
    'count', (SELECT count(*) FROM public.class_group_members c WHERE c.group_id = g.id)) ORDER BY g.name), '[]'::jsonb)
  FROM public.class_groups g JOIN public.class_group_members m ON m.group_id = g.id AND m.user_id = auth.uid()
  WHERE public.peer_can_chat(auth.uid());
$$;

-- ---- Administrator controls (2FA required) ----
CREATE OR REPLACE FUNCTION public.peer_admin_get()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT COALESCE(public.is_admin_aal2(), false) THEN RAISE EXCEPTION 'Administrator verification required' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT jsonb_build_object('dm', s.dm_enabled, 'group', s.group_enabled, 'screenShare', s.screen_share_students,
    'blocked', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', b.user_id, 'name', COALESCE((SELECT c.full_name FROM public.client_directory c WHERE c.auth_user_id = b.user_id), 'Student'))) FROM public.peer_blocks b), '[]'::jsonb),
    'groups', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'open', g.chat_enabled) ORDER BY g.name) FROM public.class_groups g), '[]'::jsonb))
    FROM public.peer_settings s WHERE s.id = 1);
END $$;

CREATE OR REPLACE FUNCTION public.peer_admin_set(p_dm boolean, p_group boolean, p_screen boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT COALESCE(public.is_admin_aal2(), false) THEN RAISE EXCEPTION 'Administrator verification required' USING ERRCODE = '42501'; END IF;
  UPDATE public.peer_settings SET dm_enabled = COALESCE(p_dm, dm_enabled), group_enabled = COALESCE(p_group, group_enabled),
    screen_share_students = COALESCE(p_screen, screen_share_students) WHERE id = 1;
END $$;

CREATE OR REPLACE FUNCTION public.peer_admin_block(p_user uuid, p_on boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT COALESCE(public.is_admin_aal2(), false) THEN RAISE EXCEPTION 'Administrator verification required' USING ERRCODE = '42501'; END IF;
  IF p_on THEN INSERT INTO public.peer_blocks (user_id, blocked_by) VALUES (p_user, auth.uid()) ON CONFLICT DO NOTHING;
  ELSE DELETE FROM public.peer_blocks WHERE user_id = p_user; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.peer_admin_group(p_group uuid, p_open boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT COALESCE(public.is_admin_aal2(), false) THEN RAISE EXCEPTION 'Administrator verification required' USING ERRCODE = '42501'; END IF;
  UPDATE public.class_groups SET chat_enabled = p_open WHERE id = p_group;
END $$;

-- Administrator oversight: recent student messages, and hide one.
CREATE OR REPLACE FUNCTION public.peer_admin_recent(p_limit int DEFAULT 40)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT COALESCE(public.is_admin_aal2(), false) THEN RAISE EXCEPTION 'Administrator verification required' USING ERRCODE = '42501'; END IF;
  RETURN COALESCE((SELECT jsonb_agg(x) FROM (
    SELECT m.id, m.body, m.created_at AS "createdAt", t.kind,
      (SELECT c.full_name FROM public.client_directory c WHERE c.auth_user_id = m.sender_id) AS "senderName",
      CASE WHEN t.kind = 'group' THEN (SELECT g.name FROM public.class_groups g WHERE g.id = t.group_id) END AS "groupName"
    FROM public.peer_messages m JOIN public.peer_threads t ON t.id = m.thread_id
    WHERE m.deleted_at IS NULL ORDER BY m.created_at DESC LIMIT LEAST(GREATEST(p_limit, 1), 200)) x), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.peer_admin_hide(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT COALESCE(public.is_admin_aal2(), false) THEN RAISE EXCEPTION 'Administrator verification required' USING ERRCODE = '42501'; END IF;
  UPDATE public.peer_messages SET deleted_at = now() WHERE id = p_id;
END $$;

REVOKE ALL ON FUNCTION public.peer_can_chat(uuid), public.peer_status(), public.peer_directory(), public.peer_open_dm(uuid), public.peer_open_group(uuid),
  public.peer_thread_ok(uuid, boolean), public.peer_send(uuid, text, text), public.peer_messages_get(uuid, int), public.peer_threads_mine(), public.peer_groups_mine(),
  public.peer_admin_get(), public.peer_admin_set(boolean, boolean, boolean), public.peer_admin_block(uuid, boolean), public.peer_admin_group(uuid, boolean),
  public.peer_admin_recent(int), public.peer_admin_hide(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.peer_status(), public.peer_directory(), public.peer_open_dm(uuid), public.peer_open_group(uuid),
  public.peer_send(uuid, text, text), public.peer_messages_get(uuid, int), public.peer_threads_mine(), public.peer_groups_mine(),
  public.peer_admin_get(), public.peer_admin_set(boolean, boolean, boolean), public.peer_admin_block(uuid, boolean), public.peer_admin_group(uuid, boolean),
  public.peer_admin_recent(int), public.peer_admin_hide(uuid) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
SELECT 'Authaly database is ready (version 30, student and group chat)' AS result;
