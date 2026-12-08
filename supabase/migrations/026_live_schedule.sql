-- AUTHALY 026: scheduled live classes, and students asking their teacher for a class time.
-- Needs 013, 018 and 025. Adds only. Safe to re-run. No data is deleted.
-- The teacher sets a time; at that time the teacher's own app starts the class by itself.
-- A student can ask for a time; the teacher accepts, changes the time, or declines.
BEGIN;

CREATE TABLE IF NOT EXISTS public.live_schedule (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  starts_at timestamptz NOT NULL,
  mode text NOT NULL DEFAULT 'video' CHECK (mode IN ('audio', 'video')),
  only_user uuid REFERENCES auth.users(id) ON DELETE CASCADE,   -- empty means every student
  request_id uuid,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'started', 'cancelled', 'missed')),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz);
CREATE INDEX IF NOT EXISTS idx_live_schedule_due ON public.live_schedule (status, starts_at);
ALTER TABLE public.live_schedule ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.live_schedule FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.live_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  wanted_at timestamptz NOT NULL,
  mode text NOT NULL DEFAULT 'video' CHECK (mode IN ('audio', 'video')),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled')),
  reply text NOT NULL DEFAULT '' CHECK (char_length(reply) <= 300),
  schedule_id uuid REFERENCES public.live_schedule(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz);
CREATE INDEX IF NOT EXISTS idx_live_requests_status ON public.live_requests (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_live_requests_student ON public.live_requests (student_id, created_at DESC);
ALTER TABLE public.live_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.live_requests FROM anon, authenticated;

-- Time shown in notifications: Nigeria time, because that is where the classes are.
CREATE OR REPLACE FUNCTION public.live_time_text(t timestamptz)
RETURNS text LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT to_char(t AT TIME ZONE 'Africa/Lagos', 'Dy DD Mon, HH12:MI AM') || ' (Nigeria time)';
$$;

CREATE OR REPLACE FUNCTION public.live_person_name(u uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT COALESCE(NULLIF(btrim(p.full_name), ''), NULLIF(split_part(p.email, '@', 1), '')) FROM public.profiles p WHERE p.id = u), 'A student');
$$;
REVOKE ALL ON FUNCTION public.live_person_name(uuid) FROM PUBLIC, anon, authenticated;

-- ---------- the teacher's side ----------

CREATE OR REPLACE FUNCTION public.live_schedule_create(
  p_title text, p_starts_at timestamptz, p_mode text DEFAULT 'video', p_note text DEFAULT '', p_only_user uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v uuid; t text := btrim(COALESCE(p_title, ''));
BEGIN
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'Administrator verification required' USING ERRCODE = '42501'; END IF;
  IF char_length(t) < 1 OR char_length(t) > 120 THEN RAISE EXCEPTION 'Write a title for the class (up to 120 letters).' USING ERRCODE = '22023'; END IF;
  IF p_starts_at IS NULL OR p_starts_at < now() - interval '2 minutes' THEN RAISE EXCEPTION 'Choose a time that has not passed.' USING ERRCODE = '22023'; END IF;
  IF p_starts_at > now() + interval '180 days' THEN RAISE EXCEPTION 'Choose a time within the next 6 months.' USING ERRCODE = '22023'; END IF;
  IF (SELECT count(*) FROM public.live_schedule WHERE status = 'scheduled') >= 60 THEN RAISE EXCEPTION 'There are already 60 waiting classes. Cancel some first.' USING ERRCODE = '22023'; END IF;
  IF p_only_user IS NOT NULL AND NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_only_user) THEN RAISE EXCEPTION 'That student was not found.' USING ERRCODE = '22023'; END IF;

  INSERT INTO public.live_schedule (title, note, starts_at, mode, only_user, created_by)
  VALUES (t, left(btrim(COALESCE(p_note, '')), 500), p_starts_at, CASE WHEN p_mode = 'audio' THEN 'audio' ELSE 'video' END, p_only_user, auth.uid())
  RETURNING id INTO v;

  INSERT INTO public.notifications (user_id, title, body, tab)
  SELECT p.id, 'Live class scheduled', t || ' - ' || public.live_time_text(p_starts_at), 'live'
  FROM public.profiles p
  WHERE p.status::text = 'active' AND p.id <> auth.uid() AND (p_only_user IS NULL OR p.id = p_only_user);
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.live_schedule_cancel(p_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.live_schedule%ROWTYPE;
BEGIN
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'Administrator verification required' USING ERRCODE = '42501'; END IF;
  UPDATE public.live_schedule SET status = 'cancelled' WHERE id = p_id AND status = 'scheduled' RETURNING * INTO s;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE public.live_requests SET status = 'cancelled', reply = 'The teacher cancelled this class.', decided_at = now()
   WHERE id = s.request_id AND status = 'accepted';
  INSERT INTO public.notifications (user_id, title, body, tab)
  SELECT p.id, 'Live class cancelled', s.title || ' - ' || public.live_time_text(s.starts_at), 'live'
  FROM public.profiles p
  WHERE p.status::text = 'active' AND p.id <> auth.uid() AND (s.only_user IS NULL OR p.id = s.only_user);
  RETURN true;
END $$;

-- The teacher's app asks this every few seconds while it is open: is a class due now?
CREATE OR REPLACE FUNCTION public.live_schedule_due()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.live_schedule%ROWTYPE; is_on boolean;
BEGIN
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'Administrator verification required' USING ERRCODE = '42501'; END IF;
  UPDATE public.live_schedule SET status = 'missed' WHERE status = 'scheduled' AND starts_at < now() - interval '3 hours';
  SELECT EXISTS (SELECT 1 FROM public.live_session WHERE id = 1 AND is_live AND heartbeat_at > now() - interval '90 seconds') INTO is_on;
  SELECT * INTO s FROM public.live_schedule WHERE status = 'scheduled' AND starts_at <= now() + interval '3 seconds' ORDER BY starts_at LIMIT 1;
  IF NOT FOUND THEN RETURN jsonb_build_object('due', false, 'live', is_on); END IF;
  RETURN jsonb_build_object('due', true, 'live', is_on, 'id', s.id, 'title', s.title, 'mode', s.mode, 'onlyUser', s.only_user, 'startsAt', s.starts_at);
END $$;

CREATE OR REPLACE FUNCTION public.live_schedule_started(p_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'Administrator verification required' USING ERRCODE = '42501'; END IF;
  UPDATE public.live_schedule SET status = 'started', started_at = now() WHERE id = p_id AND status = 'scheduled';
  RETURN FOUND;
END $$;

-- What the teacher sees: every waiting class, and who it is for.
-- What a student sees: classes for everyone, and classes made only for that student.
CREATE OR REPLACE FUNCTION public.live_schedule_list()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE boss boolean := public.is_super_admin(); out jsonb;
BEGIN
  IF NOT (boss OR public.is_active_user()) THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', s.id, 'title', s.title, 'note', s.note, 'startsAt', s.starts_at, 'mode', s.mode,
      'private', s.only_user IS NOT NULL, 'mine', s.only_user = auth.uid(),
      'forName', CASE WHEN boss AND s.only_user IS NOT NULL THEN public.live_person_name(s.only_user) END,
      'requestId', s.request_id) ORDER BY s.starts_at), '[]'::jsonb)
    INTO out
    FROM (SELECT * FROM public.live_schedule x
           WHERE x.status = 'scheduled' AND x.starts_at > now() - interval '3 hours'
             AND (boss OR x.only_user IS NULL OR x.only_user = auth.uid())
           ORDER BY x.starts_at LIMIT 30) s;
  RETURN out;
END $$;

-- ---------- students asking ----------

CREATE OR REPLACE FUNCTION public.live_request_create(p_wanted_at timestamptz, p_mode text DEFAULT 'video', p_note text DEFAULT '')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v uuid; nm text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_user() THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  IF p_wanted_at IS NULL OR p_wanted_at < now() + interval '5 minutes' THEN RAISE EXCEPTION 'Choose a time that is at least 5 minutes from now.' USING ERRCODE = '22023'; END IF;
  IF p_wanted_at > now() + interval '60 days' THEN RAISE EXCEPTION 'Choose a time within the next 60 days.' USING ERRCODE = '22023'; END IF;
  IF (SELECT count(*) FROM public.live_requests WHERE student_id = auth.uid() AND status = 'pending') >= 3 THEN
    RAISE EXCEPTION 'You already have 3 requests waiting for your teacher.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.live_requests (student_id, wanted_at, mode, note)
  VALUES (auth.uid(), p_wanted_at, CASE WHEN p_mode = 'audio' THEN 'audio' ELSE 'video' END, left(btrim(COALESCE(p_note, '')), 500))
  RETURNING id INTO v;
  nm := public.live_person_name(auth.uid());
  INSERT INTO public.notifications (user_id, title, body, tab)
  SELECT r.user_id, 'Live class request', nm || ' asks for a live class on ' || public.live_time_text(p_wanted_at), 'live'
  FROM (SELECT DISTINCT user_id FROM public.user_roles WHERE role::text = 'super_admin') r;
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.live_request_mine()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_user() THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', r.id, 'wantedAt', r.wanted_at, 'mode', r.mode, 'note', r.note, 'status', r.status, 'reply', r.reply,
      'startsAt', s.starts_at, 'createdAt', r.created_at) ORDER BY r.created_at DESC)
    FROM (SELECT * FROM public.live_requests WHERE student_id = auth.uid() ORDER BY created_at DESC LIMIT 20) r
    LEFT JOIN public.live_schedule s ON s.id = r.schedule_id), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.live_request_cancel(p_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_user() THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  UPDATE public.live_requests SET status = 'cancelled', decided_at = now() WHERE id = p_id AND student_id = auth.uid() AND status = 'pending';
  RETURN FOUND;
END $$;

-- ---------- the teacher answering ----------

CREATE OR REPLACE FUNCTION public.live_request_list()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'Administrator verification required' USING ERRCODE = '42501'; END IF;
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', r.id, 'studentId', r.student_id, 'studentName', public.live_person_name(r.student_id), 'wantedAt', r.wanted_at,
      'mode', r.mode, 'note', r.note, 'status', r.status, 'reply', r.reply, 'createdAt', r.created_at)
      ORDER BY (r.status = 'pending') DESC, r.created_at DESC)
    FROM (SELECT * FROM public.live_requests ORDER BY (status = 'pending') DESC, created_at DESC LIMIT 40) r), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.live_request_decide(
  p_id uuid, p_accept boolean, p_starts_at timestamptz DEFAULT NULL, p_reply text DEFAULT '', p_everyone boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.live_requests%ROWTYPE; sid uuid; at_time timestamptz; nm text; why text := left(btrim(COALESCE(p_reply, '')), 300);
BEGIN
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'Administrator verification required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO r FROM public.live_requests WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'That request was not found.' USING ERRCODE = '22023'; END IF;
  IF r.status <> 'pending' THEN RAISE EXCEPTION 'This request was already answered.' USING ERRCODE = '22023'; END IF;
  nm := public.live_person_name(r.student_id);

  IF NOT COALESCE(p_accept, false) THEN
    UPDATE public.live_requests SET status = 'declined', reply = why, decided_at = now() WHERE id = p_id;
    INSERT INTO public.notifications (user_id, title, body, tab)
    VALUES (r.student_id, 'Live class request declined', CASE WHEN why = '' THEN 'Your teacher cannot do that time.' ELSE why END, 'live');
    RETURN jsonb_build_object('ok', true, 'accepted', false);
  END IF;

  at_time := COALESCE(p_starts_at, r.wanted_at);
  IF at_time < now() - interval '2 minutes' THEN RAISE EXCEPTION 'That time has passed. Choose a new time.' USING ERRCODE = '22023'; END IF;
  IF at_time > now() + interval '180 days' THEN RAISE EXCEPTION 'Choose a time within the next 6 months.' USING ERRCODE = '22023'; END IF;

  INSERT INTO public.live_schedule (title, note, starts_at, mode, only_user, request_id, created_by)
  VALUES ('Class with ' || nm, r.note, at_time, r.mode, CASE WHEN COALESCE(p_everyone, false) THEN NULL ELSE r.student_id END, r.id, auth.uid())
  RETURNING id INTO sid;
  UPDATE public.live_requests SET status = 'accepted', reply = why, schedule_id = sid, decided_at = now() WHERE id = p_id;

  INSERT INTO public.notifications (user_id, title, body, tab)
  VALUES (r.student_id, 'Live class accepted', 'Your class starts ' || public.live_time_text(at_time) || CASE WHEN why = '' THEN '' ELSE '. ' || why END, 'live');
  IF COALESCE(p_everyone, false) THEN
    INSERT INTO public.notifications (user_id, title, body, tab)
    SELECT p.id, 'Live class scheduled', 'Class with ' || nm || ' - ' || public.live_time_text(at_time), 'live'
    FROM public.profiles p WHERE p.status::text = 'active' AND p.id NOT IN (r.student_id, auth.uid());
  END IF;
  RETURN jsonb_build_object('ok', true, 'accepted', true, 'scheduleId', sid);
END $$;

REVOKE ALL ON FUNCTION
  public.live_schedule_create(text, timestamptz, text, text, uuid), public.live_schedule_cancel(uuid), public.live_schedule_due(),
  public.live_schedule_started(uuid), public.live_schedule_list(), public.live_request_create(timestamptz, text, text),
  public.live_request_mine(), public.live_request_cancel(uuid), public.live_request_list(),
  public.live_request_decide(uuid, boolean, timestamptz, text, boolean)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.live_schedule_create(text, timestamptz, text, text, uuid), public.live_schedule_cancel(uuid), public.live_schedule_due(),
  public.live_schedule_started(uuid), public.live_schedule_list(), public.live_request_create(timestamptz, text, text),
  public.live_request_mine(), public.live_request_cancel(uuid), public.live_request_list(),
  public.live_request_decide(uuid, boolean, timestamptz, text, boolean)
  TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
SELECT 'Authaly database is ready (version 26, live schedule)' AS result;
