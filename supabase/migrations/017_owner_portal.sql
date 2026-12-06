-- AUTHALY 017: Owner Maintenance (Nexa Entry), batch 1. Needs 016. Safe to re-run. Deletes nothing.
BEGIN;

-- 1. The owner role can only be created or changed by the database administrator (SQL Editor),
--    never by the app, a student, or a Super Administrator.
CREATE OR REPLACE FUNCTION public.guard_owner_role()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE touches boolean;
BEGIN
  touches := (TG_OP <> 'DELETE' AND NEW.role::text = 'owner') OR (TG_OP <> 'INSERT' AND OLD.role::text = 'owner');
  IF touches AND session_user NOT IN ('postgres', 'supabase_admin') AND current_user <> 'service_role' THEN
    RAISE EXCEPTION 'The owner role can only be changed from the Supabase SQL Editor' USING ERRCODE = '42501';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
DROP TRIGGER IF EXISTS trg_guard_owner_role ON public.user_roles;
CREATE TRIGGER trg_guard_owner_role BEFORE INSERT OR UPDATE OR DELETE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.guard_owner_role();

-- 2. Owner means the owner role AND a completed second verification step.
CREATE OR REPLACE FUNCTION public.has_owner_role()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role::text = 'owner');
$$;
CREATE OR REPLACE FUNCTION public.is_owner()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_owner_role() AND COALESCE(auth.jwt() ->> 'aal', '') = 'aal2';
$$;

-- 3. Audit log: the server reads the IP address, the browser cannot supply one.
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS ip_address text;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS user_agent text;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS outcome text NOT NULL DEFAULT 'success';
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs (created_at DESC);

CREATE OR REPLACE FUNCTION public.request_ip()
RETURNS text LANGUAGE plpgsql STABLE AS $$
DECLARE h text := nullif(current_setting('request.headers', true), '');
BEGIN
  RETURN nullif(btrim(split_part(COALESCE((h::json) ->> 'x-forwarded-for', ''), ',', 1)), '');
EXCEPTION WHEN others THEN RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.owner_log(p_action text, p_outcome text DEFAULT 'success', p_detail text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE h text := nullif(current_setting('request.headers', true), '');
BEGIN
  IF NOT public.has_owner_role() THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  IF p_action NOT IN ('owner.login', 'owner.mfa.enrolled', 'owner.mfa.verified', 'owner.mfa.failed', 'owner.logout') THEN
    RAISE EXCEPTION 'Unknown action' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.audit_logs (actor_id, actor_email, action, target_resource, payload, ip_address, user_agent, outcome)
  SELECT auth.uid(), u.email, p_action, 'owner_session', jsonb_build_object('detail', left(COALESCE(p_detail, ''), 200)),
         public.request_ip(), left(COALESCE((h::json) ->> 'user-agent', ''), 200),
         CASE WHEN p_outcome = 'failure' THEN 'failure' ELSE 'success' END
  FROM auth.users u WHERE u.id = auth.uid();
END $$;

-- Any signed-in account that tries the owner entrance without the role is recorded (once a minute at most).
CREATE OR REPLACE FUNCTION public.owner_entry_denied()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE h text := nullif(current_setting('request.headers', true), '');
BEGIN
  IF auth.uid() IS NULL OR EXISTS (SELECT 1 FROM public.audit_logs WHERE actor_id = auth.uid()
       AND action = 'owner.entry.denied' AND created_at > now() - interval '1 minute') THEN RETURN; END IF;
  INSERT INTO public.audit_logs (actor_id, actor_email, action, target_resource, ip_address, user_agent, outcome)
  SELECT auth.uid(), u.email, 'owner.entry.denied', 'owner_session', public.request_ip(),
         left(COALESCE((h::json) ->> 'user-agent', ''), 200), 'denied'
  FROM auth.users u WHERE u.id = auth.uid();
END $$;

-- 4. Real figures for the dashboard. Nothing private: counts only.
CREATE OR REPLACE FUNCTION public.owner_overview()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_owner() THEN RAISE EXCEPTION 'Owner verification required' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'students', (SELECT count(DISTINCT user_id) FROM public.user_roles WHERE role::text = 'student'),
    'teachers', (SELECT count(DISTINCT user_id) FROM public.user_roles WHERE role::text = 'super_admin'),
    'suspended', (SELECT count(*) FROM public.profiles WHERE status::text = 'suspended'),
    'pending', (SELECT count(*) FROM public.profiles WHERE status::text = 'pending'),
    'online', (SELECT count(*) FROM public.client_directory WHERE is_online AND last_seen_at > now() - interval '5 minutes'),
    'live', COALESCE((SELECT is_live AND heartbeat_at > now() - interval '30 seconds' FROM public.live_session WHERE id = 1), false),
    'liveMode', (SELECT mode FROM public.live_session WHERE id = 1),
    'chatEnabled', COALESCE((SELECT is_enabled FROM public.chat_settings WHERE id = 1), true),
    'events24h', (SELECT count(*) FROM public.audit_logs WHERE created_at > now() - interval '24 hours'),
    'problems24h', (SELECT count(*) FROM public.audit_logs WHERE created_at > now() - interval '24 hours' AND outcome <> 'success'));
END $$;

CREATE OR REPLACE FUNCTION public.owner_audit(p_limit int DEFAULT 50, p_offset int DEFAULT 0, p_search text DEFAULT NULL)
RETURNS TABLE (id uuid, created_at timestamptz, actor_email text, action text, target_resource text, ip_address text, outcome text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_owner() THEN RAISE EXCEPTION 'Owner verification required' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT a.id, a.created_at, a.actor_email, a.action, a.target_resource, a.ip_address, a.outcome
  FROM public.audit_logs a
  WHERE p_search IS NULL OR p_search = '' OR a.action ILIKE '%' || replace(replace(p_search, '%', ''), '_', '') || '%'
        OR a.actor_email ILIKE '%' || replace(replace(p_search, '%', ''), '_', '') || '%'
  ORDER BY a.created_at DESC LIMIT least(GREATEST(p_limit, 1), 200) OFFSET GREATEST(p_offset, 0);
END $$;

REVOKE ALL ON FUNCTION public.has_owner_role(), public.is_owner(), public.request_ip(),
  public.owner_log(text, text, text), public.owner_entry_denied(), public.owner_overview(),
  public.owner_audit(int, int, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_owner_role(), public.is_owner(), public.request_ip(),
  public.owner_log(text, text, text), public.owner_entry_denied(), public.owner_overview(),
  public.owner_audit(int, int, text) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
SELECT 'Authaly database is ready (version 18, owner portal)' AS result;
