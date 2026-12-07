-- AUTHALY 024: owner posts (announcements, updates, images, files) to chosen groups, and a real maintenance mode.
-- Needs 017 and 021. Safe to re-run. Adds only. Deletes nothing.
BEGIN;

-- ---------- 1. Posts from the owner ----------
CREATE TABLE IF NOT EXISTS public.broadcasts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 120),
  body text NOT NULL DEFAULT '' CHECK (length(body) <= 2000),
  kind text NOT NULL DEFAULT 'announcement' CHECK (kind IN ('announcement', 'update', 'notice', 'image', 'file')),
  audiences text[] NOT NULL CHECK (cardinality(audiences) BETWEEN 1 AND 3 AND audiences <@ ARRAY['student', 'teacher', 'admin']::text[]),
  file_path text CHECK (file_path IS NULL OR file_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]{1,80}$'),
  file_name text CHECK (file_name IS NULL OR length(file_name) <= 120),
  file_type text CHECK (file_type IS NULL OR file_type IN ('image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf')),
  expires_at timestamptz,
  status text NOT NULL DEFAULT 'live' CHECK (status IN ('live', 'withdrawn')),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS idx_broadcasts_live ON public.broadcasts (created_at DESC) WHERE status = 'live';
ALTER TABLE public.broadcasts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.broadcasts FROM anon, authenticated;

-- Which groups the signed-in person belongs to. The owner belongs to all of them.
CREATE OR REPLACE FUNCTION public.viewer_groups()
RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE g text[] := '{}'; is_adm boolean; is_tch boolean;
BEGIN
  IF auth.uid() IS NULL THEN RETURN g; END IF;
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role::text IN ('super_admin', 'owner', 'admin')) INTO is_adm;
  SELECT EXISTS (SELECT 1 FROM public.teacher_applications WHERE user_id = auth.uid() AND status = 'approved') INTO is_tch;
  IF is_adm THEN g := g || 'admin'::text; END IF;
  IF is_tch THEN g := g || 'teacher'::text; END IF;
  IF NOT is_adm AND NOT is_tch THEN g := g || 'student'::text; END IF;
  RETURN g;
END $$;

CREATE OR REPLACE FUNCTION public.my_broadcasts()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE g text[];
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  g := public.viewer_groups();
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('id', b.id, 'title', b.title, 'body', b.body, 'kind', b.kind, 'filePath', b.file_path,
      'fileName', b.file_name, 'fileType', b.file_type, 'at', b.created_at) ORDER BY b.created_at DESC)
    FROM (SELECT * FROM public.broadcasts WHERE status = 'live' AND (expires_at IS NULL OR expires_at > now()) AND audiences && g
          ORDER BY created_at DESC LIMIT 30) b), '[]'::jsonb);
END $$;

-- Used by file storage: a person may open a file only if a live post for their group points to it.
CREATE OR REPLACE FUNCTION public.can_view_broadcast_file(p_path text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_owner_role() OR EXISTS (SELECT 1 FROM public.broadcasts b WHERE b.file_path = p_path AND b.status = 'live'
    AND (b.expires_at IS NULL OR b.expires_at > now()) AND b.audiences && public.viewer_groups());
$$;

CREATE OR REPLACE FUNCTION public.owner_broadcast_create(p_title text, p_body text, p_kind text, p_audiences text[], p_path text, p_name text, p_type text, p_expires timestamptz)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
  IF NOT COALESCE(public.is_owner(), false) THEN RAISE EXCEPTION 'Owner verification required' USING ERRCODE = '42501'; END IF;
  IF p_audiences IS NULL OR cardinality(p_audiences) = 0 THEN RAISE EXCEPTION 'Choose who will see this post.' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.broadcasts (title, body, kind, audiences, file_path, file_name, file_type, expires_at, created_by)
  VALUES (btrim(p_title), COALESCE(p_body, ''), p_kind, p_audiences, nullif(p_path, ''), left(nullif(p_name, ''), 120), nullif(p_type, ''), p_expires, auth.uid())
  RETURNING id INTO v_id;
  PERFORM public.audit_event('broadcast.create', 'broadcast', jsonb_build_object('id', v_id, 'audiences', p_audiences, 'kind', p_kind));
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.owner_broadcast_list()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT COALESCE(public.is_owner(), false) THEN RAISE EXCEPTION 'Owner verification required' USING ERRCODE = '42501'; END IF;
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('id', id, 'title', title, 'body', body, 'kind', kind, 'audiences', to_jsonb(audiences), 'filePath', file_path,
      'fileName', file_name, 'fileType', file_type, 'status', status, 'expiresAt', expires_at, 'at', created_at) ORDER BY created_at DESC)
    FROM (SELECT * FROM public.broadcasts ORDER BY created_at DESC LIMIT 50) b), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.owner_broadcast_withdraw(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT COALESCE(public.is_owner(), false) THEN RAISE EXCEPTION 'Owner verification required' USING ERRCODE = '42501'; END IF;
  UPDATE public.broadcasts SET status = 'withdrawn' WHERE id = p_id AND status = 'live';
  IF NOT FOUND THEN RAISE EXCEPTION 'That post is not live.' USING ERRCODE = '22023'; END IF;
  PERFORM public.audit_event('broadcast.withdraw', 'broadcast', jsonb_build_object('id', p_id));
END $$;

-- ---------- 2. Maintenance mode ----------
CREATE TABLE IF NOT EXISTS public.maintenance_mode (
  id integer PRIMARY KEY CHECK (id = 1),
  is_on boolean NOT NULL DEFAULT false,
  title text NOT NULL DEFAULT 'We are in maintenance' CHECK (length(btrim(title)) BETWEEN 1 AND 80),
  reason text NOT NULL DEFAULT '' CHECK (length(reason) <= 600),
  back_at text NOT NULL DEFAULT '' CHECK (length(back_at) <= 80),
  updated_at timestamptz NOT NULL DEFAULT now());
INSERT INTO public.maintenance_mode (id) VALUES (1) ON CONFLICT DO NOTHING;
ALTER TABLE public.maintenance_mode ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.maintenance_mode FROM anon, authenticated;

-- Anyone may ask whether maintenance is on (the sign-in pages need to know).
CREATE OR REPLACE FUNCTION public.maintenance_status()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('on', is_on, 'title', title, 'reason', reason, 'backAt', back_at, 'at', updated_at) FROM public.maintenance_mode WHERE id = 1;
$$;

CREATE OR REPLACE FUNCTION public.owner_maintenance_save(p_on boolean, p_title text, p_reason text, p_back_at text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT COALESCE(public.is_owner(), false) THEN RAISE EXCEPTION 'Owner verification required' USING ERRCODE = '42501'; END IF;
  IF COALESCE(p_on, false) AND length(btrim(COALESCE(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'Write the reason people will see.' USING ERRCODE = '22023'; END IF;
  UPDATE public.maintenance_mode SET is_on = COALESCE(p_on, false), title = COALESCE(nullif(btrim(p_title), ''), 'We are in maintenance'),
    reason = left(btrim(COALESCE(p_reason, '')), 600), back_at = left(btrim(COALESCE(p_back_at, '')), 80), updated_at = now() WHERE id = 1;
  PERFORM public.audit_event('maintenance.' || CASE WHEN p_on THEN 'on' ELSE 'off' END, 'maintenance_mode', jsonb_build_object('reason', left(COALESCE(p_reason, ''), 120)));
END $$;

REVOKE ALL ON FUNCTION public.viewer_groups(), public.my_broadcasts(), public.can_view_broadcast_file(text),
  public.owner_broadcast_create(text, text, text, text[], text, text, text, timestamptz), public.owner_broadcast_list(), public.owner_broadcast_withdraw(uuid),
  public.maintenance_status(), public.owner_maintenance_save(boolean, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_status() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viewer_groups(), public.my_broadcasts(), public.can_view_broadcast_file(text),
  public.owner_broadcast_create(text, text, text, text[], text, text, text, timestamptz), public.owner_broadcast_list(), public.owner_broadcast_withdraw(uuid),
  public.owner_maintenance_save(boolean, text, text, text) TO authenticated;

-- ---------- 3. Private file storage for post attachments ----------
DO $$ BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('broadcasts', 'broadcasts', false, 10485760, ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf'])
    ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;
    DROP POLICY IF EXISTS "broadcasts_owner_insert" ON storage.objects;
    CREATE POLICY "broadcasts_owner_insert" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'broadcasts' AND public.is_owner());
    DROP POLICY IF EXISTS "broadcasts_read" ON storage.objects;
    CREATE POLICY "broadcasts_read" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'broadcasts' AND public.can_view_broadcast_file(name));
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;
SELECT 'Authaly database is ready (version 24, owner posts and maintenance mode)' AS result;
