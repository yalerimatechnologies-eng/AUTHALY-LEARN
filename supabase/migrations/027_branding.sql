-- AUTHALY 027: Owner branding (application name, logo, footer) inside the existing owner site settings.
-- Needs 020. Adds only. Safe to re-run. Nothing is deleted and old published versions stay valid.
-- Branding lives in the same draft / publish / rollback system as the look of the app, so there is one place to manage it.
-- Everyone may read the published branding. Only the owner (with 2-step login) can change it.
BEGIN;

-- 1. The original branding, used until the owner publishes a change.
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
    'maintenance', jsonb_build_object('on', false, 'message', ''),
    'brand', jsonb_build_object(
      'name', 'Authaly',
      'logo', NULL,
      'footer', jsonb_build_object(
        'poweredBy', 'Powered By', 'company', 'Yalerima Technologies Limited', 'notice', 'All Rights Reserved.',
        'yearMode', 'fixed', 'year', 2026,
        'show', jsonb_build_object('login', true, 'app', true, 'download', true, 'maintenance', true))));
$$;

-- 2. The rules for branding. Settings saved before this file have no "brand" part and stay valid.
CREATE OR REPLACE FUNCTION public.validate_brand(b jsonb)
RETURNS text LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE k text; v text;
BEGIN
  IF jsonb_typeof(b) IS DISTINCT FROM 'object' THEN RETURN 'The branding settings must be an object.'; END IF;
  FOR k IN SELECT jsonb_object_keys(b) LOOP
    IF k NOT IN ('name', 'logo', 'footer') THEN RETURN 'Unknown branding setting: ' || left(k, 20); END IF;
  END LOOP;

  v := b ->> 'name';
  IF jsonb_typeof(b -> 'name') IS DISTINCT FROM 'string' OR v IS NULL OR length(btrim(v)) NOT BETWEEN 1 AND 40 OR v ~ '[<>]' OR v ~ '[[:cntrl:]]' THEN
    RETURN 'The application name must be 1 to 40 letters, without < or >.';
  END IF;

  IF jsonb_typeof(b -> 'logo') = 'string' THEN
    v := b ->> 'logo';
    IF v !~ '^logos/[A-Za-z0-9._-]{1,80}$' OR v !~* '\.(png|jpe?g|webp)$' THEN RETURN 'The logo file name is not valid.'; END IF;
  ELSIF b -> 'logo' IS NOT NULL AND jsonb_typeof(b -> 'logo') IS DISTINCT FROM 'null' THEN
    RETURN 'The logo must be a file or empty.';
  END IF;

  IF jsonb_typeof(b -> 'footer') IS DISTINCT FROM 'object' THEN RETURN 'The footer settings are missing.'; END IF;
  FOR k IN SELECT jsonb_object_keys(b -> 'footer') LOOP
    IF k NOT IN ('poweredBy', 'company', 'notice', 'yearMode', 'year', 'show') THEN RETURN 'Unknown footer setting: ' || left(k, 20); END IF;
  END LOOP;
  v := b #>> '{footer,poweredBy}';
  IF jsonb_typeof(b #> '{footer,poweredBy}') IS DISTINCT FROM 'string' OR v IS NULL OR length(btrim(v)) NOT BETWEEN 1 AND 40 OR v ~ '[<>]' OR v ~ '[[:cntrl:]]' THEN RETURN 'The "Powered By" words must be 1 to 40 letters, without < or >.'; END IF;
  v := b #>> '{footer,company}';
  IF jsonb_typeof(b #> '{footer,company}') IS DISTINCT FROM 'string' OR v IS NULL OR length(btrim(v)) NOT BETWEEN 1 AND 80 OR v ~ '[<>]' OR v ~ '[[:cntrl:]]' THEN RETURN 'The company name must be 1 to 80 letters, without < or >.'; END IF;
  v := COALESCE(b #>> '{footer,notice}', '');
  IF jsonb_typeof(b #> '{footer,notice}') IS DISTINCT FROM 'string' OR length(v) > 120 OR v ~ '[<>]' OR v ~ '[[:cntrl:]]' THEN RETURN 'The copyright notice is at most 120 letters, without < or >.'; END IF;
  IF (b #>> '{footer,yearMode}') IS NULL OR (b #>> '{footer,yearMode}') NOT IN ('fixed', 'auto') THEN RETURN 'The year setting must be fixed or automatic.'; END IF;
  IF jsonb_typeof(b #> '{footer,year}') IS DISTINCT FROM 'number' OR (b #>> '{footer,year}')::numeric NOT BETWEEN 2000 AND 2100 OR (b #>> '{footer,year}')::numeric <> trunc((b #>> '{footer,year}')::numeric) THEN
    RETURN 'The year must be a whole number from 2000 to 2100.';
  END IF;
  FOREACH k IN ARRAY ARRAY['login', 'app', 'download', 'maintenance'] LOOP
    IF jsonb_typeof(b #> ARRAY['footer', 'show', k]) IS DISTINCT FROM 'boolean' THEN RETURN 'Choose where the footer shows (' || k || ').'; END IF;
  END LOOP;
  RETURN NULL;
EXCEPTION WHEN others THEN
  RETURN 'Some branding settings are missing or not in the right form.';
END $$;

-- 3. The same checks as 020, plus the branding part (only when it is there).
CREATE OR REPLACE FUNCTION public.validate_site_config(c jsonb)
RETURNS text LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE k text; v text; hexre constant text := '^#[0-9A-Fa-f]{6}$'; bad text;
  known constant text[] := ARRAY['classes', 'days', 'quizzes_done', 'average', 'lessons', 'quizzes_open'];
  order_arr text[]; hidden_arr text[]; tabs constant text[] := ARRAY['home', 'lessons', 'quizzes', 'news', 'live', 'chat'];
BEGIN
  IF jsonb_typeof(c) <> 'object' THEN RETURN 'The settings must be an object.'; END IF;
  FOR k IN SELECT jsonb_object_keys(c) LOOP
    IF k NOT IN ('colors', 'skeleton', 'shape', 'type', 'student', 'maintenance', 'brand') THEN RETURN 'Unknown setting: ' || left(k, 30); END IF;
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

  IF c -> 'brand' IS NOT NULL THEN
    bad := public.validate_brand(c -> 'brand');
    IF bad IS NOT NULL THEN RETURN bad; END IF;
  END IF;
  RETURN NULL;
EXCEPTION WHEN others THEN
  RETURN 'Some settings are missing or not in the right form.';
END $$;

REVOKE ALL ON FUNCTION public.site_config_defaults(), public.validate_brand(jsonb), public.validate_site_config(jsonb) FROM PUBLIC, anon, authenticated;

-- 4. Logo pictures. Anyone may see them (the sign-in page needs the logo), only the owner may add one.
-- Pictures are never replaced or deleted: an older logo stays in storage, so going back to an older version still works.
DO $$ BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('branding', 'branding', true, 1048576, ARRAY['image/png', 'image/jpeg', 'image/webp'])
    ON CONFLICT (id) DO UPDATE SET public = true, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;
    DROP POLICY IF EXISTS "branding_owner_insert" ON storage.objects;
    CREATE POLICY "branding_owner_insert" ON storage.objects FOR INSERT TO authenticated
      WITH CHECK (bucket_id = 'branding' AND public.is_owner() AND name ~ '^logos/[A-Za-z0-9._-]{1,80}$' AND lower(name) ~ '\.(png|jpe?g|webp)$');
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;
SELECT 'Authaly database is ready (version 27, owner branding)' AS result;
