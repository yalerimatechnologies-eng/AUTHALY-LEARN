-- AUTHALY 012: repair student sign-up and sign-in. Safe to run more than once.
-- Deletes nothing. Never grants any role except 'student'.
BEGIN;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS full_name text,
  ADD COLUMN IF NOT EXISTS status text DEFAULT 'active';
ALTER TABLE public.profiles ALTER COLUMN status SET DEFAULT 'active';

-- The sign-up trigger uses only columns guaranteed above (008_stage1 needed
-- avatar_url and account_status, which not every database has).
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (NEW.id, NEW.email, left(COALESCE(NEW.raw_user_meta_data->>'full_name', ''), 80))
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    full_name = COALESCE(NULLIF(EXCLUDED.full_name, ''), public.profiles.full_name);
  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = NEW.id) THEN
    INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'student');
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created AFTER INSERT OR UPDATE OF email, raw_user_meta_data ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Accounts created while sign-up was broken: add the missing profile / student role.
INSERT INTO public.profiles (id, email, full_name)
SELECT u.id, u.email, left(COALESCE(u.raw_user_meta_data->>'full_name', ''), 80) FROM auth.users u
WHERE NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = u.id);
DO $$ DECLARE r record; BEGIN
  FOR r IN SELECT u.id FROM auth.users u
           WHERE NOT EXISTS (SELECT 1 FROM public.user_roles x WHERE x.user_id = u.id) LOOP
    INSERT INTO public.user_roles (user_id, role) VALUES (r.id, 'student');
  END LOOP;
END $$;

-- Sign-in reads the learner's own role and profile.
GRANT SELECT ON public.profiles, public.user_roles TO authenticated;
DROP POLICY IF EXISTS authaly_own_profile_read ON public.profiles;
CREATE POLICY authaly_own_profile_read ON public.profiles FOR SELECT TO authenticated USING (id = auth.uid());
DROP POLICY IF EXISTS authaly_own_role_read ON public.user_roles;
CREATE POLICY authaly_own_role_read ON public.user_roles FOR SELECT TO authenticated USING (user_id = auth.uid());

COMMIT;

-- Health report (no personal data). Send this table back if anything still fails.
SELECT 'accounts without profile' AS check_name,
       (SELECT count(*) FROM auth.users u WHERE NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = u.id))::text AS result
UNION ALL SELECT 'accounts without role',
       (SELECT count(*) FROM auth.users u WHERE NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = u.id))::text
UNION ALL SELECT 'student accounts', (SELECT count(*) FROM public.user_roles WHERE role::text = 'student')::text
UNION ALL SELECT 'row security on profiles, user_roles',
       (SELECT string_agg(relname || '=' || relrowsecurity::text, ', ' ORDER BY relname) FROM pg_class
        WHERE oid IN ('public.profiles'::regclass, 'public.user_roles'::regclass))
UNION ALL SELECT 'triggers on sign-up',
       (SELECT string_agg(tgname, ', ' ORDER BY tgname) FROM pg_trigger WHERE tgrelid = 'auth.users'::regclass AND NOT tgisinternal)
UNION ALL SELECT 'required profile columns without default',
       COALESCE((SELECT string_agg(column_name, ', ') FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'profiles' AND is_nullable = 'NO'
          AND column_default IS NULL AND column_name NOT IN ('id','email','full_name')), 'none')
UNION ALL SELECT 'chat upgrade (008_stage1) applied',
       (SELECT count(*) > 0 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'chat_messages' AND column_name = 'thread_id')::text;
