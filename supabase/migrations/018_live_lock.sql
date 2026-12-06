-- AUTHALY 018: the teacher can keep students in the class until it ends. Needs 017. Safe to re-run.
BEGIN;
ALTER TABLE public.live_session ADD COLUMN IF NOT EXISTS locked boolean NOT NULL DEFAULT false;

-- A new class always starts unlocked.
CREATE OR REPLACE FUNCTION public.live_begin(p_mode text DEFAULT 'audio')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v uuid;
BEGIN
  v := public.live_start();
  UPDATE public.live_session SET mode = CASE WHEN p_mode = 'video' THEN 'video' ELSE 'audio' END, locked = false WHERE id = 1;
  DELETE FROM public.live_hands WHERE user_id IS NOT NULL;
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.live_lock(p_on boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT COALESCE(public.is_admin_aal2(), false) THEN RAISE EXCEPTION 'Administrator verification required' USING ERRCODE = '42501'; END IF;
  UPDATE public.live_session SET locked = p_on WHERE id = 1 AND is_live;
  RETURN COALESCE((SELECT locked FROM public.live_session WHERE id = 1), false);
END $$;

CREATE OR REPLACE FUNCTION public.live_status()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT jsonb_build_object('live', true, 'sessionId', s.session_id, 'mode', s.mode, 'locked', s.locked,
      'speak', EXISTS (SELECT 1 FROM public.live_hands h
                       WHERE h.user_id = auth.uid() AND h.session_id = s.session_id AND h.allowed))
    FROM public.live_session s
    WHERE s.id = 1 AND s.is_live AND s.heartbeat_at > now() - interval '30 seconds'
      AND (public.is_super_admin() OR public.is_active_user())), jsonb_build_object('live', false));
$$;

REVOKE ALL ON FUNCTION public.live_lock(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.live_lock(boolean) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
SELECT 'Authaly database is ready (version 19)' AS result;
