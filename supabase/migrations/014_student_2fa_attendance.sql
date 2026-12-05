-- AUTHALY 014: server-enforced student two-factor and real attendance. Needs 013. Safe to re-run.
BEGIN;
-- A learner who switched on two-factor must have completed it before reading anything.
CREATE OR REPLACE FUNCTION public.is_active_user()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND status::text = 'active')
     AND (COALESCE(auth.jwt()->>'aal', 'aal1') = 'aal2'
          OR NOT EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = auth.uid() AND f.status::text = 'verified'));
$$;

CREATE TABLE IF NOT EXISTS public.attendance (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('day','class')),
  ref text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, kind, ref));
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.attendance FROM anon, authenticated;

-- Records today's visit (and the running live class if joined) and returns the totals.
CREATE OR REPLACE FUNCTION public.record_visit(p_class boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_active_user() THEN RAISE EXCEPTION 'Account is not active'; END IF;
  INSERT INTO public.attendance (user_id, kind, ref)
  VALUES (auth.uid(), 'day', to_char(now() AT TIME ZONE 'Africa/Lagos', 'YYYY-MM-DD'))
  ON CONFLICT DO NOTHING;
  IF p_class THEN
    INSERT INTO public.attendance (user_id, kind, ref)
    SELECT auth.uid(), 'class', session_id::text FROM public.live_session
    WHERE id = 1 AND is_live AND heartbeat_at > now() - interval '30 seconds'
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN (SELECT jsonb_build_object('days', count(*) FILTER (WHERE kind = 'day'),
                                    'classes', count(*) FILTER (WHERE kind = 'class'))
          FROM public.attendance WHERE user_id = auth.uid());
END $$;
REVOKE ALL ON FUNCTION public.record_visit(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_visit(boolean) TO authenticated;
COMMIT;
SELECT 'Authaly database is ready (version 14)' AS result;
