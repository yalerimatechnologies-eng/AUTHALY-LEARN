-- AUTHALY 029: everyone can see everyone's profile picture. Additive and safe to run again.
-- Pictures stay in profiles.avatar_url (each person can only change their own). This function lets a signed-in, active person
-- read the pictures of the people they chat with. The shared "Teacher" in chat shows the picture of the main teacher account.
BEGIN;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS avatar_url text;

CREATE OR REPLACE FUNCTION public.chat_avatars(p_ids text[])
RETURNS TABLE (id text, avatar_url text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id text; v_pic text;
BEGIN
  IF NOT (public.is_active_user() OR public.is_admin_aal2()) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  FOREACH v_id IN ARRAY (SELECT COALESCE(p_ids[1:100], ARRAY[]::text[])) LOOP
    v_pic := NULL;
    IF v_id = 'admin-governance-node' THEN
      SELECT p.avatar_url INTO v_pic
        FROM public.profiles p JOIN public.user_roles r ON r.user_id = p.id
       WHERE r.role IN ('super_admin', 'instructor', 'owner') AND COALESCE(p.avatar_url, '') <> ''
       ORDER BY p.created_at LIMIT 1;
    ELSIF v_id ~ '^[0-9a-fA-F-]{36}$' THEN
      SELECT p.avatar_url INTO v_pic FROM public.profiles p WHERE p.id = v_id::uuid;
    END IF;
    IF v_pic IS NOT NULL AND (v_pic ~ '^preset:[0-9]{1,2}$'
       OR (v_pic ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$' AND length(v_pic) <= 30000)) THEN
      id := v_id; avatar_url := v_pic; RETURN NEXT;
    END IF;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.chat_avatars(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_avatars(text[]) TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';
SELECT 'Authaly database is ready (version 29, profile pictures for everyone)' AS result;
