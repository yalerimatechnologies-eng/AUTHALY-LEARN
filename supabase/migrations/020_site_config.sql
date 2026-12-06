-- AUTHALY 020: Owner site settings with draft, publish and rollback. Needs 017. Safe to re-run. Deletes nothing.
-- The owner saves a draft, publishes it, and can go back to any earlier published version.
-- Everyone (even before signing in) may READ the published look. Only the owner (with 2-step login) can change it.
BEGIN;

CREATE TABLE IF NOT EXISTS public.site_config_versions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  config jsonb NOT NULL,
  status text NOT NULL CHECK (status IN ('draft', 'published', 'archived')),
  note text CHECK (note IS NULL OR length(note) <= 200),
  created_by uuid,
  created_by_email text,
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz);
CREATE UNIQUE INDEX IF NOT EXISTS uq_site_config_one_draft ON public.site_config_versions ((true)) WHERE status = 'draft';
CREATE UNIQUE INDEX IF NOT EXISTS uq_site_config_one_published ON public.site_config_versions ((true)) WHERE status = 'published';
ALTER TABLE public.site_config_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.site_config_versions FROM anon, authenticated;

-- Colour maths, so unreadable text can never be saved.
CREATE OR REPLACE FUNCTION public.hex_luminance(h text)
RETURNS numeric LANGUAGE sql IMMUTABLE AS $$
  WITH c AS (SELECT unnest(ARRAY[
      ('x' || substr(h, 2, 2))::bit(8)::int, ('x' || substr(h, 4, 2))::bit(8)::int, ('x' || substr(h, 6, 2))::bit(8)::int]) / 255.0 AS v, generate_series(1, 3) AS i)
  SELECT sum(CASE WHEN v <= 0.03928 THEN v / 12.92 ELSE power((v + 0.055) / 1.055, 2.4) END
         * CASE i WHEN 1 THEN 0.2126 WHEN 2 THEN 0.7152 ELSE 0.0722 END) FROM c;
$$;
CREATE OR REPLACE FUNCTION public.hex_contrast(a text, b text)
RETURNS numeric LANGUAGE sql IMMUTABLE AS $$
  SELECT (greatest(public.hex_luminance(a), public.hex_luminance(b)) + 0.05) / (least(public.hex_luminance(a), public.hex_luminance(b)) + 0.05);
$$;

CREATE OR REPLACE FUNCTION public.site_config_defaults()
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_build_object(
    'colors', jsonb_build_object('bg', '#F8FAFC', 'surface', '#FFFFFF', 'text', '#0A0D14', 'border', '#E2E8F0', 'accent', '#0055FF'),
    'skeleton', jsonb_build_object('base', '#E2E8F0', 'highlight', '#F8FAFC', 'style', 'sweep', 'seconds', 1.4),
    'shape', jsonb_build_object('cardRadius', 22, 'buttonRadius', 14, 'shadow', 'soft'),
    'type', jsonb_build_object('scale', 1),
    'student', jsonb_build_object(
      'headline', 'Your learning today',
      'cardOrder', jsonb_build_array('classes', 'days', 'quizzes_done', 'average', 'lessons', 'quizzes_open'),
      'cardsHidden', '[]'::jsonb,
      'labels', jsonb_build_object('home', 'Home', 'lessons', 'Lessons', 'quizzes', 'Quizzes', 'news', 'News', 'live', 'Live', 'chat', 'Chat')),
    'maintenance', jsonb_build_object('on', false, 'message', ''));
$$;

-- Returns NULL when the settings are valid, otherwise a plain sentence saying what is wrong.
CREATE OR REPLACE FUNCTION public.validate_site_config(c jsonb)
RETURNS text LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE k text; v text; hexre constant text := '^#[0-9A-Fa-f]{6}$';
  known constant text[] := ARRAY['classes', 'days', 'quizzes_done', 'average', 'lessons', 'quizzes_open'];
  order_arr text[]; hidden_arr text[]; tabs constant text[] := ARRAY['home', 'lessons', 'quizzes', 'news', 'live', 'chat'];
BEGIN
  IF jsonb_typeof(c) <> 'object' THEN RETURN 'The settings must be an object.'; END IF;
  FOR k IN SELECT jsonb_object_keys(c) LOOP
    IF k NOT IN ('colors', 'skeleton', 'shape', 'type', 'student', 'maintenance') THEN RETURN 'Unknown setting: ' || left(k, 30); END IF;
  END LOOP;

  FOREACH k IN ARRAY ARRAY['bg', 'surface', 'text', 'border', 'accent'] LOOP
    v := c #>> ARRAY['colors', k];
    IF v IS NULL OR v !~ hexre THEN RETURN 'Colour "' || k || '" must look like #0055FF.'; END IF;
  END LOOP;
  IF public.hex_contrast(c #>> '{colors,text}', c #>> '{colors,bg}') < 4.5 THEN RETURN 'Text and background are too close in colour. Text would be hard to read.'; END IF;
  IF public.hex_contrast(c #>> '{colors,text}', c #>> '{colors,surface}') < 4.5 THEN RETURN 'Text and card colour are too close. Text would be hard to read.'; END IF;
  IF public.hex_contrast(c #>> '{colors,accent}', c #>> '{colors,surface}') < 3 THEN RETURN 'The accent colour is too faint on cards.'; END IF;
  IF public.hex_contrast('#FFFFFF', c #>> '{colors,accent}') < 3 THEN RETURN 'White button text would be hard to read on this accent colour.'; END IF;

  IF (c #>> '{skeleton,base}') !~ hexre OR (c #>> '{skeleton,highlight}') !~ hexre THEN RETURN 'Loading colours must look like #E2E8F0.'; END IF;
  IF (c #>> '{skeleton,style}') NOT IN ('sweep', 'pulse', 'still') THEN RETURN 'Loading style must be sweep, pulse or still.'; END IF;
  IF (c #>> '{skeleton,seconds}')::numeric NOT BETWEEN 0.6 AND 4 THEN RETURN 'Loading speed must be between 0.6 and 4 seconds.'; END IF;

  IF (c #>> '{shape,cardRadius}')::int NOT BETWEEN 0 AND 32 OR (c #>> '{shape,buttonRadius}')::int NOT BETWEEN 0 AND 32 THEN RETURN 'Corner roundness must be between 0 and 32.'; END IF;
  IF (c #>> '{shape,shadow}') NOT IN ('none', 'soft', 'deep') THEN RETURN 'Shadow must be none, soft or deep.'; END IF;
  IF (c #>> '{type,scale}')::numeric NOT BETWEEN 0.9 AND 1.2 THEN RETURN 'Text size must be between 90% and 120%.'; END IF;

  v := c #>> '{student,headline}';
  IF v IS NULL OR length(btrim(v)) NOT BETWEEN 1 AND 60 OR v ~ '[<>]' THEN RETURN 'The home headline must be 1 to 60 letters, without < or >.'; END IF;
  SELECT array_agg(x) INTO order_arr FROM jsonb_array_elements_text(c #> '{student,cardOrder}') x;
  SELECT array_agg(x) INTO hidden_arr FROM jsonb_array_elements_text(c #> '{student,cardsHidden}') x;
  IF order_arr IS NULL OR NOT (order_arr <@ known) OR cardinality(order_arr) <> (SELECT count(DISTINCT x) FROM unnest(order_arr) x) THEN RETURN 'The card order is not valid.'; END IF;
  IF hidden_arr IS NOT NULL AND NOT (hidden_arr <@ known) THEN RETURN 'A hidden card is not valid.'; END IF;
  IF hidden_arr IS NOT NULL AND cardinality(hidden_arr) >= cardinality(known) THEN RETURN 'At least one home card must stay visible.'; END IF;
  FOR k IN SELECT jsonb_object_keys(c #> '{student,labels}') LOOP
    IF NOT (k = ANY (tabs)) THEN RETURN 'Unknown menu name: ' || left(k, 20); END IF;
    v := c #>> ARRAY['student', 'labels', k];
    IF v IS NULL OR length(btrim(v)) NOT BETWEEN 1 AND 14 OR v ~ '[<>]' THEN RETURN 'Menu names must be 1 to 14 letters, without < or >.'; END IF;
  END LOOP;

  IF jsonb_typeof(c #> '{maintenance,on}') <> 'boolean' THEN RETURN 'Maintenance must be on or off.'; END IF;
  v := COALESCE(c #>> '{maintenance,message}', '');
  IF length(v) > 200 OR v ~ '[<>]' THEN RETURN 'The maintenance message is at most 200 letters, without < or >.'; END IF;
  IF (c #>> '{maintenance,on}') = 'true' AND length(btrim(v)) = 0 THEN RETURN 'Write the maintenance message before turning it on.'; END IF;
  RETURN NULL;
EXCEPTION WHEN others THEN
  RETURN 'Some settings are missing or not in the right form.';
END $$;

-- What every device reads. Published look only. No secrets live here.
CREATE OR REPLACE FUNCTION public.site_config_current()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT jsonb_build_object('version', id, 'config', config)
                   FROM public.site_config_versions WHERE status = 'published'), jsonb_build_object('version', 0, 'config', NULL));
$$;

CREATE OR REPLACE FUNCTION public.owner_config_get()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT COALESCE(public.is_owner(), false) THEN RAISE EXCEPTION 'Owner verification required' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'defaults', public.site_config_defaults(),
    'draft', (SELECT config FROM public.site_config_versions WHERE status = 'draft'),
    'published', (SELECT jsonb_build_object('id', id, 'config', config) FROM public.site_config_versions WHERE status = 'published'),
    'history', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', h.id, 'note', h.note, 'by', h.created_by_email, 'at', h.published_at, 'current', h.status = 'published') ORDER BY h.published_at DESC)
                         FROM (SELECT * FROM public.site_config_versions WHERE published_at IS NOT NULL ORDER BY published_at DESC LIMIT 30) h), '[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.owner_config_audit(p_action text, p_detail jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE h text := nullif(current_setting('request.headers', true), '');
BEGIN
  INSERT INTO public.audit_logs (actor_id, actor_email, action, target_resource, payload, ip_address, user_agent, outcome)
  SELECT auth.uid(), u.email, p_action, 'site_config', p_detail, public.request_ip(),
         left(COALESCE((h::json) ->> 'user-agent', ''), 200), 'success'
  FROM auth.users u WHERE u.id = auth.uid();
END $$;

CREATE OR REPLACE FUNCTION public.owner_config_save(p_config jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE bad text; who text;
BEGIN
  IF NOT COALESCE(public.is_owner(), false) THEN RAISE EXCEPTION 'Owner verification required' USING ERRCODE = '42501'; END IF;
  bad := public.validate_site_config(p_config);
  IF bad IS NOT NULL THEN RAISE EXCEPTION '%', bad USING ERRCODE = '22023'; END IF;
  SELECT email INTO who FROM auth.users WHERE id = auth.uid();
  DELETE FROM public.site_config_versions WHERE status = 'draft';
  INSERT INTO public.site_config_versions (config, status, created_by, created_by_email) VALUES (p_config, 'draft', auth.uid(), who);
  PERFORM public.owner_config_audit('owner.config.save', jsonb_build_object('summary', 'Draft saved'));
END $$;

-- Publishing copies the draft into a new numbered version; the one it replaces is kept for rollback.
CREATE OR REPLACE FUNCTION public.owner_config_publish(p_note text DEFAULT NULL)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d jsonb; bad text; who text; nid bigint;
BEGIN
  IF NOT COALESCE(public.is_owner(), false) THEN RAISE EXCEPTION 'Owner verification required' USING ERRCODE = '42501'; END IF;
  SELECT config INTO d FROM public.site_config_versions WHERE status = 'draft';
  IF d IS NULL THEN RAISE EXCEPTION 'Save a draft first.' USING ERRCODE = '22023'; END IF;
  bad := public.validate_site_config(d);
  IF bad IS NOT NULL THEN RAISE EXCEPTION '%', bad USING ERRCODE = '22023'; END IF;
  SELECT email INTO who FROM auth.users WHERE id = auth.uid();
  UPDATE public.site_config_versions SET status = 'archived' WHERE status = 'published';
  INSERT INTO public.site_config_versions (config, status, note, created_by, created_by_email, published_at)
  VALUES (d, 'published', left(NULLIF(btrim(COALESCE(p_note, '')), ''), 200), auth.uid(), who, now()) RETURNING id INTO nid;
  PERFORM public.owner_config_audit('owner.config.publish', jsonb_build_object('version', nid));
  RETURN nid;
END $$;

CREATE OR REPLACE FUNCTION public.owner_config_rollback(p_id bigint)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE old jsonb; bad text; who text; nid bigint;
BEGIN
  IF NOT COALESCE(public.is_owner(), false) THEN RAISE EXCEPTION 'Owner verification required' USING ERRCODE = '42501'; END IF;
  SELECT config INTO old FROM public.site_config_versions WHERE id = p_id AND published_at IS NOT NULL;
  IF old IS NULL THEN RAISE EXCEPTION 'That version does not exist.' USING ERRCODE = '22023'; END IF;
  bad := public.validate_site_config(old);
  IF bad IS NOT NULL THEN RAISE EXCEPTION '%', bad USING ERRCODE = '22023'; END IF;
  SELECT email INTO who FROM auth.users WHERE id = auth.uid();
  UPDATE public.site_config_versions SET status = 'archived' WHERE status = 'published';
  INSERT INTO public.site_config_versions (config, status, note, created_by, created_by_email, published_at)
  VALUES (old, 'published', 'Rollback to version ' || p_id, auth.uid(), who, now()) RETURNING id INTO nid;
  DELETE FROM public.site_config_versions WHERE status = 'draft';
  INSERT INTO public.site_config_versions (config, status, created_by, created_by_email) VALUES (old, 'draft', auth.uid(), who);
  PERFORM public.owner_config_audit('owner.config.rollback', jsonb_build_object('from', p_id, 'version', nid));
  RETURN nid;
END $$;

REVOKE ALL ON FUNCTION public.hex_luminance(text), public.hex_contrast(text, text), public.site_config_defaults(),
  public.validate_site_config(jsonb), public.site_config_current(), public.owner_config_get(),
  public.owner_config_audit(text, jsonb), public.owner_config_save(jsonb), public.owner_config_publish(text),
  public.owner_config_rollback(bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.site_config_current() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_config_get(), public.owner_config_save(jsonb), public.owner_config_publish(text),
  public.owner_config_rollback(bigint) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
SELECT 'Authaly database is ready (version 21, owner site settings)' AS result;
