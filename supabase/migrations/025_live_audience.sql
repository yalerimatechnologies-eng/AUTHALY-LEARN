-- AUTHALY 025: the administrator chooses which students can join a live class.
-- Needs 013, 016 and 018. Safe to re-run. Adds only; no data is deleted except the old guest lists of finished classes.
-- Default is everyone, so nothing changes until the administrator picks students.
BEGIN;

ALTER TABLE public.live_session ADD COLUMN IF NOT EXISTS everyone boolean NOT NULL DEFAULT true;

-- Who may join the class that is on now.
CREATE TABLE IF NOT EXISTS public.live_allowed (
  session_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  PRIMARY KEY (session_id, user_id));
ALTER TABLE public.live_allowed ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.live_allowed FROM anon, authenticated;

-- The choice made before a class starts. The next class uses it once, then it is cleared.
CREATE TABLE IF NOT EXISTS public.live_audience_next (
  id int PRIMARY KEY CHECK (id = 1),
  everyone boolean NOT NULL DEFAULT true,
  user_ids uuid[] NOT NULL DEFAULT '{}');
ALTER TABLE public.live_audience_next ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.live_audience_next FROM anon, authenticated;

-- Starting a class. Same as before (018), but only the chosen students are notified and allowed in.
CREATE OR REPLACE FUNCTION public.live_begin(p_mode text DEFAULT 'audio')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v uuid := gen_random_uuid(); n public.live_audience_next%ROWTYPE; every boolean := true; ids uuid[] := '{}';
BEGIN
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'Administrator verification required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO n FROM public.live_audience_next WHERE id = 1;
  IF FOUND THEN every := COALESCE(n.everyone, true); ids := COALESCE(n.user_ids, '{}'); END IF;
  DELETE FROM public.live_audience_next WHERE id = 1;

  INSERT INTO public.live_session (id, session_id, is_live, heartbeat_at) VALUES (1, v, true, now())
  ON CONFLICT (id) DO UPDATE SET session_id = v, is_live = true, heartbeat_at = now();
  UPDATE public.live_session
     SET mode = CASE WHEN p_mode = 'video' THEN 'video' ELSE 'audio' END, locked = false, everyone = every
   WHERE id = 1;

  DELETE FROM public.live_allowed WHERE session_id <> v;
  IF NOT every THEN
    INSERT INTO public.live_allowed (session_id, user_id)
    SELECT v, x FROM unnest(ids) x WHERE EXISTS (SELECT 1 FROM auth.users u WHERE u.id = x)
    ON CONFLICT DO NOTHING;
  END IF;
  DELETE FROM public.live_hands WHERE user_id IS NOT NULL;

  INSERT INTO public.notifications (user_id, title, body, tab)
  SELECT p.id, 'Live class started', 'Open the Live tab to join', 'live'
  FROM public.profiles p
  WHERE p.status::text = 'active' AND (every OR p.id = ANY(ids));
  RETURN v;
END $$;

-- What a student sees. A student who is not chosen sees no class at all (and no session number to join with).
CREATE OR REPLACE FUNCTION public.live_status()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  -- A locked or backgrounded phone slows its timers, so the teacher's heartbeat can arrive late.
  -- Up to 90 seconds late still counts as live. Later than that the class is 'stale' (interrupted), not ended:
  -- it only ends when the teacher ends it.
  SELECT COALESCE((SELECT CASE WHEN s.heartbeat_at > now() - interval '90 seconds'
      THEN jsonb_build_object('live', true, 'sessionId', s.session_id, 'mode', s.mode, 'locked', s.locked,
        'speak', EXISTS (SELECT 1 FROM public.live_hands h
                         WHERE h.user_id = auth.uid() AND h.session_id = s.session_id AND h.allowed))
      ELSE jsonb_build_object('live', false, 'stale', true, 'sessionId', s.session_id, 'mode', s.mode, 'locked', s.locked) END
    FROM public.live_session s
    WHERE s.id = 1 AND s.is_live
      AND (public.is_super_admin()
           OR (public.is_active_user()
               AND (s.everyone OR EXISTS (SELECT 1 FROM public.live_allowed a WHERE a.session_id = s.session_id AND a.user_id = auth.uid()))))),
    jsonb_build_object('live', false, 'stale', false));
$$;

-- Administrator: read the current choice (the class that is on, or the one that will start next).
CREATE OR REPLACE FUNCTION public.live_audience_get()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.live_session%ROWTYPE; n public.live_audience_next%ROWTYPE; is_on boolean := false;
BEGIN
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'Administrator verification required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.live_session WHERE id = 1;
  is_on := FOUND AND s.is_live AND s.heartbeat_at > now() - interval '90 seconds';
  IF is_on THEN
    RETURN jsonb_build_object('live', true, 'everyone', s.everyone,
      'ids', COALESCE((SELECT jsonb_agg(user_id) FROM public.live_allowed WHERE session_id = s.session_id), '[]'::jsonb));
  END IF;
  SELECT * INTO n FROM public.live_audience_next WHERE id = 1;
  RETURN jsonb_build_object('live', false, 'everyone', COALESCE(n.everyone, true), 'ids', to_jsonb(COALESCE(n.user_ids, '{}'::uuid[])));
END $$;

-- Administrator: save the choice. While a class is on it takes effect at once; otherwise it is kept for the next class.
CREATE OR REPLACE FUNCTION public.live_audience_save(p_everyone boolean, p_ids uuid[] DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.live_session%ROWTYPE; is_on boolean := false; every boolean := COALESCE(p_everyone, true);
        ids uuid[]; old_every boolean; old_ids uuid[];
BEGIN
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'Administrator verification required' USING ERRCODE = '42501'; END IF;
  SELECT COALESCE(array_agg(DISTINCT u.id), '{}') INTO ids FROM auth.users u WHERE u.id = ANY(COALESCE(p_ids, '{}'));
  IF NOT every AND cardinality(ids) = 0 THEN RAISE EXCEPTION 'Choose at least one student, or choose everyone.' USING ERRCODE = '22023'; END IF;

  SELECT * INTO s FROM public.live_session WHERE id = 1;
  is_on := FOUND AND s.is_live AND s.heartbeat_at > now() - interval '90 seconds';

  IF is_on THEN
    old_every := s.everyone;
    SELECT COALESCE(array_agg(user_id), '{}') INTO old_ids FROM public.live_allowed WHERE session_id = s.session_id;
    UPDATE public.live_session SET everyone = every WHERE id = 1;
    DELETE FROM public.live_allowed WHERE session_id = s.session_id;
    IF NOT every THEN
      INSERT INTO public.live_allowed (session_id, user_id) SELECT s.session_id, x FROM unnest(ids) x ON CONFLICT DO NOTHING;
    END IF;
    -- students who can join now but could not before are told
    INSERT INTO public.notifications (user_id, title, body, tab)
    SELECT p.id, 'Live class is on', 'Open the Live tab to join', 'live'
    FROM public.profiles p
    WHERE p.status::text = 'active' AND (every OR p.id = ANY(ids)) AND NOT (old_every OR p.id = ANY(old_ids));
  ELSE
    INSERT INTO public.live_audience_next (id, everyone, user_ids) VALUES (1, every, CASE WHEN every THEN '{}' ELSE ids END)
    ON CONFLICT (id) DO UPDATE SET everyone = EXCLUDED.everyone, user_ids = EXCLUDED.user_ids;
  END IF;
  RETURN jsonb_build_object('live', is_on, 'everyone', every, 'count', CASE WHEN every THEN NULL ELSE cardinality(ids) END);
END $$;

REVOKE ALL ON FUNCTION public.live_audience_get(), public.live_audience_save(boolean, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.live_audience_get(), public.live_audience_save(boolean, uuid[]) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
SELECT 'Authaly database is ready (version 25, live audience)' AS result;
