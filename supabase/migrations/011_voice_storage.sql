-- AUTHALY 011: private file storage for voice messages. Requires 008. Safe to run again.
BEGIN;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('voice', 'voice', false, 52428800, ARRAY['audio/webm','audio/ogg','audio/mp4'])
ON CONFLICT (id) DO UPDATE SET public = false,
  file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Students upload into their own folder; admin uploads into admin/<recipient>/.
DROP POLICY IF EXISTS "voice_insert" ON storage.objects;
CREATE POLICY "voice_insert" ON storage.objects FOR INSERT TO authenticated WITH CHECK (
  bucket_id = 'voice' AND (
    (public.is_super_admin() AND split_part(name,'/',1) = 'admin')
    OR (public.is_active_user() AND split_part(name,'/',1) = auth.uid()::text)));

DROP POLICY IF EXISTS "voice_read" ON storage.objects;
CREATE POLICY "voice_read" ON storage.objects FOR SELECT TO authenticated USING (
  bucket_id = 'voice' AND (public.is_super_admin() OR (public.is_active_user() AND (
    split_part(name,'/',1) = auth.uid()::text
    OR name LIKE 'admin/' || auth.uid()::text || '/%'
    OR name LIKE 'admin/ALL_CLIENTS/%'))));

DROP POLICY IF EXISTS "voice_admin_delete" ON storage.objects;
CREATE POLICY "voice_admin_delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'voice' AND public.is_super_admin());

-- A student message may only point at that student's own recording.
DROP POLICY IF EXISTS "chat_insert" ON public.chat_messages;
CREATE POLICY "chat_insert" ON public.chat_messages FOR INSERT TO authenticated WITH CHECK (
  public.is_super_admin() OR (public.is_active_user()
    AND sender_id = auth.uid()::text AND sender_role = 'client'
    AND recipient_id = 'admin-governance-node'
    AND length(COALESCE(text_content,'')) <= 4000
    AND length(COALESCE(media_storage_path,'')) <= 700000
    AND (media_storage_path IS NULL
         OR media_storage_path LIKE 'data:audio/%'
         OR media_storage_path LIKE 'storage:voice/' || auth.uid()::text || '/%')));

COMMIT;
SELECT 'Voice storage ready' AS result;
