-- AUTHALY 022: Android release manifest (one source of truth for the app, the /download page and the Owner Portal).
-- Needs 017 and 021. Safe to re-run. Adds only. Deletes nothing. No service-role key is used anywhere.
BEGIN;

CREATE TABLE IF NOT EXISTS public.app_releases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_name text NOT NULL CHECK (version_name ~ '^[0-9]{1,3}\.[0-9]{1,3}(\.[0-9]{1,3})?$'),
  version_code integer NOT NULL UNIQUE CHECK (version_code BETWEEN 1 AND 2100000000),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 2000),
  min_android integer NOT NULL DEFAULT 24 CHECK (min_android BETWEEN 21 AND 40),
  download_url text CHECK (download_url IS NULL OR (download_url ~ '^https://[^ ]+$' AND length(download_url) BETWEEN 12 AND 500)),
  sha256 text CHECK (sha256 IS NULL OR sha256 ~ '^[0-9a-f]{64}$'),
  size_bytes bigint CHECK (size_bytes IS NULL OR size_bytes BETWEEN 1 AND 524288000),
  mandatory boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'withdrawn')),
  withdraw_reason text CHECK (withdraw_reason IS NULL OR length(withdraw_reason) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  withdrawn_at timestamptz,
  created_by uuid,
  -- a published release must be complete: link and checksum
  CONSTRAINT release_complete CHECK (status <> 'published' OR (download_url IS NOT NULL AND sha256 IS NOT NULL)));

CREATE TABLE IF NOT EXISTS public.update_policy (
  id integer PRIMARY KEY CHECK (id = 1),
  updates_enabled boolean NOT NULL DEFAULT true,
  check_on_start boolean NOT NULL DEFAULT true,
  check_interval_hours integer NOT NULL DEFAULT 12 CHECK (check_interval_hours BETWEEN 1 AND 168),
  banner_message text NOT NULL DEFAULT '' CHECK (length(banner_message) <= 200),
  updated_at timestamptz NOT NULL DEFAULT now());
INSERT INTO public.update_policy (id) VALUES (1) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.release_events (
  id bigserial PRIMARY KEY,
  release_id uuid REFERENCES public.app_releases(id) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN ('check', 'download_start', 'download_ok', 'download_fail', 'checksum_fail', 'incompatible', 'check_fail', 'install_opened')),
  source text NOT NULL DEFAULT 'web' CHECK (source IN ('web', 'app')),
  app_version text CHECK (app_version IS NULL OR length(app_version) <= 12),
  detail text CHECK (detail IS NULL OR length(detail) <= 200),
  created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS release_events_time ON public.release_events (created_at DESC);

ALTER TABLE public.app_releases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.update_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.release_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_releases, public.update_policy, public.release_events FROM anon, authenticated;

-- ---------- public read (published only) ----------
CREATE OR REPLACE FUNCTION public.release_json(r public.app_releases)
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_build_object('id', r.id, 'versionName', r.version_name, 'versionCode', r.version_code, 'notes', r.notes,
    'minAndroid', r.min_android, 'downloadUrl', r.download_url, 'sha256', r.sha256, 'sizeBytes', r.size_bytes,
    'mandatory', r.mandatory, 'publishedAt', r.published_at);
$$;

CREATE OR REPLACE FUNCTION public.latest_release()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'release', (SELECT public.release_json(r) FROM public.app_releases r WHERE r.status = 'published' ORDER BY r.version_code DESC LIMIT 1),
    'policy', (SELECT jsonb_build_object('updatesEnabled', p.updates_enabled, 'checkOnStart', p.check_on_start,
                 'checkIntervalHours', p.check_interval_hours, 'bannerMessage', p.banner_message) FROM public.update_policy p WHERE p.id = 1),
    'serverTime', now());
$$;

CREATE OR REPLACE FUNCTION public.release_history()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(public.release_json(r) ORDER BY r.version_code DESC), '[]'::jsonb)
  FROM (SELECT * FROM public.app_releases WHERE status = 'published' ORDER BY version_code DESC LIMIT 10) r;
$$;

-- Anyone may record a download or update event. Only a short, fixed list of kinds is accepted.
CREATE OR REPLACE FUNCTION public.release_event(p_release uuid, p_kind text, p_source text, p_app_version text, p_detail text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_kind NOT IN ('check', 'download_start', 'download_ok', 'download_fail', 'checksum_fail', 'incompatible', 'check_fail', 'install_opened') THEN RETURN; END IF;
  INSERT INTO public.release_events (release_id, kind, source, app_version, detail)
  VALUES ((SELECT id FROM public.app_releases WHERE id = p_release), p_kind, CASE WHEN p_source = 'app' THEN 'app' ELSE 'web' END,
          left(p_app_version, 12), left(p_detail, 200));
END $$;

-- ---------- owner only ----------
CREATE OR REPLACE FUNCTION public.owner_release_list()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_owner() THEN RAISE EXCEPTION 'Owner only'; END IF;
  RETURN jsonb_build_object(
    'releases', COALESCE((SELECT jsonb_agg(public.release_json(r) || jsonb_build_object('status', r.status, 'withdrawReason', r.withdraw_reason,
        'createdAt', r.created_at, 'withdrawnAt', r.withdrawn_at) ORDER BY r.version_code DESC) FROM public.app_releases r), '[]'::jsonb),
    'policy', (SELECT to_jsonb(p) FROM public.update_policy p WHERE p.id = 1));
END $$;

-- Create or edit a DRAFT. Version code must be higher than every release that already exists.
CREATE OR REPLACE FUNCTION public.owner_release_save(p_id uuid, p_name text, p_code integer, p_notes text, p_min_android integer,
  p_url text, p_sha256 text, p_size bigint, p_mandatory boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid; v_max integer;
BEGIN
  IF NOT public.is_owner() THEN RAISE EXCEPTION 'Owner only'; END IF;
  IF p_id IS NULL THEN
    SELECT COALESCE(max(version_code), 0) INTO v_max FROM public.app_releases;
    IF p_code <= v_max THEN RAISE EXCEPTION 'Version code must be higher than %', v_max; END IF;
    INSERT INTO public.app_releases (version_name, version_code, notes, min_android, download_url, sha256, size_bytes, mandatory, created_by)
    VALUES (btrim(p_name), p_code, COALESCE(p_notes, ''), COALESCE(p_min_android, 24), nullif(btrim(p_url), ''), lower(nullif(btrim(p_sha256), '')),
            p_size, COALESCE(p_mandatory, false), auth.uid()) RETURNING id INTO v_id;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.app_releases WHERE id = p_id AND status = 'draft') THEN RAISE EXCEPTION 'Only a draft can be edited'; END IF;
    SELECT COALESCE(max(version_code), 0) INTO v_max FROM public.app_releases WHERE id <> p_id;
    IF p_code <= v_max THEN RAISE EXCEPTION 'Version code must be higher than %', v_max; END IF;
    UPDATE public.app_releases SET version_name = btrim(p_name), version_code = p_code, notes = COALESCE(p_notes, ''),
      min_android = COALESCE(p_min_android, 24), download_url = nullif(btrim(p_url), ''), sha256 = lower(nullif(btrim(p_sha256), '')),
      size_bytes = p_size, mandatory = COALESCE(p_mandatory, false) WHERE id = p_id;
    v_id := p_id;
  END IF;
  PERFORM public.audit_event('release.save', 'app_release', jsonb_build_object('id', v_id, 'code', p_code));
  RETURN v_id;
END $$;

-- Dry run: tells the owner what is wrong before publishing. Changes nothing.
CREATE OR REPLACE FUNCTION public.owner_release_test(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.app_releases; problems text[] := '{}'; v_pub integer;
BEGIN
  IF NOT public.is_owner() THEN RAISE EXCEPTION 'Owner only'; END IF;
  SELECT * INTO r FROM public.app_releases WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Release not found'; END IF;
  SELECT COALESCE(max(version_code), 0) INTO v_pub FROM public.app_releases WHERE status = 'published' AND id <> p_id;
  IF r.download_url IS NULL THEN problems := array_append(problems, 'Download link is missing'); END IF;
  IF r.download_url IS NOT NULL AND r.download_url !~ '\.apk(\?.*)?$' THEN problems := array_append(problems, 'Download link does not end in .apk'); END IF;
  IF r.sha256 IS NULL THEN problems := array_append(problems, 'Checksum (SHA-256) is missing'); END IF;
  IF r.size_bytes IS NULL THEN problems := array_append(problems, 'File size is missing'); END IF;
  IF length(btrim(r.notes)) < 5 THEN problems := array_append(problems, 'Release notes are too short'); END IF;
  IF r.version_code <= v_pub THEN problems := array_append(problems, 'Version code is not higher than the live release'); END IF;
  RETURN jsonb_build_object('ok', cardinality(problems) = 0, 'problems', to_jsonb(problems));
END $$;

CREATE OR REPLACE FUNCTION public.owner_release_publish(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t jsonb;
BEGIN
  IF NOT public.is_owner() THEN RAISE EXCEPTION 'Owner only'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.app_releases WHERE id = p_id AND status IN ('draft', 'withdrawn')) THEN RAISE EXCEPTION 'Release cannot be published'; END IF;
  t := public.owner_release_test(p_id);
  IF NOT (t ->> 'ok')::boolean THEN RAISE EXCEPTION 'Not ready: %', t ->> 'problems'; END IF;
  UPDATE public.app_releases SET status = 'published', published_at = now(), withdrawn_at = NULL, withdraw_reason = NULL WHERE id = p_id;
  PERFORM public.audit_event('release.publish', 'app_release', jsonb_build_object('id', p_id));
END $$;

-- Withdraw hides it from the download page and update checks. Phones that already installed it keep it.
CREATE OR REPLACE FUNCTION public.owner_release_withdraw(p_id uuid, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_owner() THEN RAISE EXCEPTION 'Owner only'; END IF;
  UPDATE public.app_releases SET status = 'withdrawn', withdrawn_at = now(), withdraw_reason = left(btrim(COALESCE(p_reason, '')), 300)
  WHERE id = p_id AND status = 'published';
  IF NOT FOUND THEN RAISE EXCEPTION 'Release is not published'; END IF;
  PERFORM public.audit_event('release.withdraw', 'app_release', jsonb_build_object('id', p_id));
END $$;

CREATE OR REPLACE FUNCTION public.owner_policy_save(p_enabled boolean, p_on_start boolean, p_hours integer, p_message text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_owner() THEN RAISE EXCEPTION 'Owner only'; END IF;
  UPDATE public.update_policy SET updates_enabled = p_enabled, check_on_start = p_on_start,
    check_interval_hours = p_hours, banner_message = left(btrim(COALESCE(p_message, '')), 200), updated_at = now() WHERE id = 1;
  PERFORM public.audit_event('release.policy', 'update_policy', jsonb_build_object('enabled', p_enabled, 'hours', p_hours));
END $$;

CREATE OR REPLACE FUNCTION public.owner_release_stats()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_owner() THEN RAISE EXCEPTION 'Owner only'; END IF;
  RETURN jsonb_build_object(
    'last7days', COALESCE((SELECT jsonb_object_agg(kind, n) FROM (SELECT kind, count(*) n FROM public.release_events WHERE created_at > now() - interval '7 days' GROUP BY kind) s), '{}'::jsonb),
    'recentErrors', COALESCE((SELECT jsonb_agg(jsonb_build_object('kind', kind, 'source', source, 'appVersion', app_version, 'detail', detail, 'at', created_at))
        FROM (SELECT * FROM public.release_events WHERE kind IN ('download_fail', 'checksum_fail', 'check_fail', 'incompatible') ORDER BY id DESC LIMIT 20) e), '[]'::jsonb),
    'audit', COALESCE((SELECT jsonb_agg(jsonb_build_object('action', action, 'at', created_at, 'by', actor_email))
        FROM (SELECT * FROM public.audit_logs WHERE action LIKE 'release.%' ORDER BY created_at DESC LIMIT 20) a), '[]'::jsonb));
END $$;

REVOKE ALL ON FUNCTION public.release_json(public.app_releases) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.latest_release(), public.release_history(), public.release_event(uuid, text, text, text, text),
  public.owner_release_list(), public.owner_release_save(uuid, text, integer, text, integer, text, text, bigint, boolean),
  public.owner_release_test(uuid), public.owner_release_publish(uuid), public.owner_release_withdraw(uuid, text),
  public.owner_policy_save(boolean, boolean, integer, text), public.owner_release_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.latest_release(), public.release_history(), public.release_event(uuid, text, text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_release_list(), public.owner_release_save(uuid, text, integer, text, integer, text, text, bigint, boolean),
  public.owner_release_test(uuid), public.owner_release_publish(uuid), public.owner_release_withdraw(uuid, text),
  public.owner_policy_save(boolean, boolean, integer, text), public.owner_release_stats() TO authenticated;

-- ---------- file storage for APK files (public download, owner-only upload) ----------
DO $$ BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit)
    VALUES ('releases', 'releases', true, 209715200)
    ON CONFLICT (id) DO UPDATE SET public = true, file_size_limit = EXCLUDED.file_size_limit;
    DROP POLICY IF EXISTS "releases_owner_insert" ON storage.objects;
    CREATE POLICY "releases_owner_insert" ON storage.objects FOR INSERT TO authenticated
      WITH CHECK (bucket_id = 'releases' AND public.is_owner() AND lower(name) LIKE '%.apk');
    DROP POLICY IF EXISTS "releases_owner_update" ON storage.objects;
    CREATE POLICY "releases_owner_update" ON storage.objects FOR UPDATE TO authenticated
      USING (bucket_id = 'releases' AND public.is_owner()) WITH CHECK (bucket_id = 'releases' AND public.is_owner());
  END IF;
END $$;

COMMIT;
