-- AUTHALY 016: audio or video classes, and students speaking with permission. Needs 015. Safe to re-run.
BEGIN;
ALTER TABLE public.live_session ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT 'audio';
ALTER TABLE public.live_hands ADD COLUMN IF NOT EXISTS allowed boolean NOT NULL DEFAULT false;
-- Video handshakes are longer than audio ones.
ALTER TABLE public.live_signals DROP CONSTRAINT IF EXISTS live_signals_sdp_check;
ALTER TABLE public.live_signals ADD CONSTRAINT live_signals_sdp_check CHECK (length(sdp) <= 60000);

CREATE OR REPLACE FUNCTION public.live_begin(p_mode text DEFAULT 'audio')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v uuid;
BEGIN
  v := public.live_start();  -- checks that the caller is the administrator
  UPDATE public.live_session SET mode = CASE WHEN p_mode = 'video' THEN 'video' ELSE 'audio' END WHERE id = 1;
  DELETE FROM public.live_hands WHERE user_id IS NOT NULL;
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.live_status()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT jsonb_build_object('live', true, 'sessionId', s.session_id, 'mode', s.mode,
      'speak', EXISTS (SELECT 1 FROM public.live_hands h
                       WHERE h.user_id = auth.uid() AND h.session_id = s.session_id AND h.allowed))
    FROM public.live_session s
    WHERE s.id = 1 AND s.is_live AND s.heartbeat_at > now() - interval '30 seconds'
      AND (public.is_super_admin() OR public.is_active_user())), jsonb_build_object('live', false));
$$;

CREATE OR REPLACE FUNCTION public.live_allow(p_user uuid, p_on boolean)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.live_hands SET allowed = p_on WHERE public.is_admin_aal2() AND user_id = p_user;
$$;

CREATE OR REPLACE FUNCTION public.live_hand_queue()
RETURNS TABLE (user_id uuid, name text, allowed boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT h.user_id, h.name, h.allowed FROM public.live_hands h
  JOIN public.live_session s ON s.id = 1 AND s.is_live AND s.session_id = h.session_id
  WHERE public.is_admin_aal2() ORDER BY h.raised_at;
$$;

REVOKE ALL ON FUNCTION public.live_begin(text), public.live_status(), public.live_allow(uuid, boolean),
  public.live_hand_queue() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.live_begin(text), public.live_status(), public.live_allow(uuid, boolean),
  public.live_hand_queue() TO authenticated;
COMMIT;
SELECT 'Authaly database is ready (version 17)' AS result;
