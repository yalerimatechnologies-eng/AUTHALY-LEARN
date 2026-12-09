-- AUTHALY 028: photos and files in chat. Additive and safe to run again. Needs 013.
-- New columns, a private storage bucket (10 MB, images, PDF and Office files only) and the server-side checks.
BEGIN;
ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS media_name  text;
ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS media_mime  text;
ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS media_bytes integer;

CREATE OR REPLACE FUNCTION public.chat_messages_before_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid     uuid := auth.uid();
  v_name    text;
  v_enabled boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_uid AND status = 'active') THEN
    RAISE EXCEPTION 'Account is not active' USING ERRCODE = '42501';
  END IF;
  IF NEW.message_type NOT IN ('text','voice','file') THEN
    RAISE EXCEPTION 'Unsupported message type' USING ERRCODE = '22023';
  END IF;

  NEW.sender_uid := v_uid;
  NEW.read_at := NULL;
  NEW.deleted_at := NULL;
  NEW.deleted_by := NULL;

  IF public.is_admin_aal2() THEN
    NEW.sender_id := 'admin-governance-node';
    NEW.sender_name := 'Super Administrator';
    NEW.sender_role := 'super_admin';
    IF NEW.recipient_id IN ('ALL_CLIENTS','broadcast') THEN
      NEW.recipient_id := 'ALL_CLIENTS';
      NEW.thread_id := 'ALL_CLIENTS';
    ELSE
      IF NOT EXISTS (SELECT 1 FROM public.user_roles
                     WHERE user_id::text = NEW.recipient_id AND role = 'student') THEN
        RAISE EXCEPTION 'Recipient is not a registered student' USING ERRCODE = '22023';
      END IF;
      NEW.thread_id := NEW.recipient_id;
    END IF;
  ELSE
    IF NOT public.has_role(v_uid, 'student') THEN
      RAISE EXCEPTION 'Only students or the verified Super Administrator may send messages'
        USING ERRCODE = '42501';
    END IF;
    SELECT is_enabled INTO v_enabled FROM public.chat_settings WHERE id = 1;
    IF COALESCE(v_enabled, true) = false THEN
      RAISE EXCEPTION 'Chat is currently disabled by the administrator' USING ERRCODE = '42501';
    END IF;
    SELECT COALESCE(NULLIF(full_name, ''), split_part(email, '@', 1)) INTO v_name
      FROM public.profiles WHERE id = v_uid;
    NEW.sender_id := v_uid::text;
    NEW.sender_name := COALESCE(v_name, 'Student');
    NEW.sender_role := 'client';
    NEW.recipient_id := 'admin-governance-node';
    NEW.thread_id := v_uid::text;
  END IF;

  IF NEW.message_type = 'text' THEN
    IF NEW.text_content IS NULL OR length(btrim(NEW.text_content)) = 0
       OR length(NEW.text_content) > 4000 THEN
      RAISE EXCEPTION 'Text messages must be 1-4000 characters' USING ERRCODE = '22023';
    END IF;
  ELSIF NEW.message_type = 'file' THEN
    IF NEW.media_storage_path IS NULL OR NEW.media_storage_path LIKE 'data:%'
       OR NEW.media_storage_path NOT LIKE NEW.thread_id || '/files/%' THEN
      RAISE EXCEPTION 'Files must be stored in the thread files folder' USING ERRCODE = '22023';
    END IF;
    IF NEW.media_name IS NULL OR length(btrim(NEW.media_name)) NOT BETWEEN 1 AND 120
       OR NEW.media_name ~ '[<>/\\]' OR NEW.media_name ~ '[[:cntrl:]]' THEN
      RAISE EXCEPTION 'The file name is not valid' USING ERRCODE = '22023';
    END IF;
    IF NEW.media_mime IS NULL OR NEW.media_mime NOT IN (
         'image/png','image/jpeg','image/webp','image/gif','application/pdf','text/plain','application/zip',
         'application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
         'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
         'application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation') THEN
      RAISE EXCEPTION 'This kind of file is not allowed' USING ERRCODE = '22023';
    END IF;
    IF NEW.media_bytes IS NULL OR NEW.media_bytes < 1 OR NEW.media_bytes > 10485760 THEN
      RAISE EXCEPTION 'Files can be at most 10 MB' USING ERRCODE = '22023';
    END IF;
    IF NEW.text_content IS NULL OR length(NEW.text_content) > 1000 THEN
      NEW.text_content := NEW.media_name;
    END IF;
  ELSE
    IF NEW.media_storage_path IS NULL
       OR NEW.media_storage_path LIKE 'data:%'
       OR NEW.media_storage_path NOT LIKE NEW.thread_id || '/%' THEN
      RAISE EXCEPTION 'Voice messages must reference a Storage object inside the thread folder'
        USING ERRCODE = '22023';
    END IF;
  END IF;
  RETURN NEW;
END $$;


DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('chat-files', 'chat-files', false, 10485760, ARRAY[
      'image/png','image/jpeg','image/webp','image/gif','application/pdf','text/plain','application/zip',
      'application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation'])
    ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 10485760, allowed_mime_types = EXCLUDED.allowed_mime_types;

    DROP POLICY IF EXISTS chat_files_select ON storage.objects;
    CREATE POLICY chat_files_select ON storage.objects FOR SELECT TO authenticated USING (
      bucket_id = 'chat-files' AND (
        public.is_admin_aal2()
        OR (public.is_active_user() AND public.has_role(auth.uid(), 'student')
            AND (storage.foldername(name))[1] IN (auth.uid()::text, 'ALL_CLIENTS'))));
    DROP POLICY IF EXISTS chat_files_insert ON storage.objects;
    CREATE POLICY chat_files_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (
      bucket_id = 'chat-files' AND (
        public.is_admin_aal2()
        OR (public.is_active_user() AND public.has_role(auth.uid(), 'student')
            AND (storage.foldername(name))[1] = auth.uid()::text)));
    DROP POLICY IF EXISTS chat_files_delete ON storage.objects;
    CREATE POLICY chat_files_delete ON storage.objects FOR DELETE TO authenticated USING (
      bucket_id = 'chat-files' AND (
        public.is_admin_aal2()
        OR (public.is_active_user() AND (storage.foldername(name))[1] = auth.uid()::text)));
  END IF;
END $$;

COMMIT;
NOTIFY pgrst, 'reload schema';
SELECT 'Authaly database is ready (version 28, chat photos and files)' AS result;
