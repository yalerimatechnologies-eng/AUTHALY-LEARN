-- Migration 005: Live Chat & Client Directory Infrastructure
-- Authaly Platform | Super Administrator Chat System

-- 1. Live chat message ledger
CREATE TABLE IF NOT EXISTS public.chat_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('super_admin', 'client')),
  recipient_id TEXT NOT NULL DEFAULT 'broadcast',
  message_type TEXT NOT NULL DEFAULT 'text' CHECK (message_type IN ('text', 'voice', 'file')),
  text_content TEXT,
  media_storage_path TEXT,
  duration_seconds INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "chat_messages_read_authenticated" ON public.chat_messages;
CREATE POLICY "chat_messages_read_authenticated" ON public.chat_messages
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "chat_messages_insert_authenticated" ON public.chat_messages;
CREATE POLICY "chat_messages_insert_authenticated" ON public.chat_messages
  FOR INSERT TO authenticated WITH CHECK (true);

CREATE INDEX IF NOT EXISTS idx_chat_messages_recipient
  ON public.chat_messages (recipient_id, created_at DESC);

-- 2. Client enrollment directory
CREATE TABLE IF NOT EXISTS public.client_directory (
  id TEXT PRIMARY KEY,
  auth_user_id UUID UNIQUE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  network_quality TEXT NOT NULL DEFAULT 'good'
    CHECK (network_quality IN ('excellent', 'good', 'weak')),
  network_speed_mbps NUMERIC NOT NULL DEFAULT 0,
  is_online BOOLEAN NOT NULL DEFAULT false,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  listening_minutes INTEGER NOT NULL DEFAULT 0,
  completed_quizzes INTEGER NOT NULL DEFAULT 0,
  downloaded_materials INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.client_directory ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "client_directory_read_authenticated" ON public.client_directory;
CREATE POLICY "client_directory_read_authenticated" ON public.client_directory
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "client_directory_super_admin_write" ON public.client_directory;
CREATE POLICY "client_directory_super_admin_write" ON public.client_directory
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = auth.uid() AND ur.role = 'super_admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = auth.uid() AND ur.role = 'super_admin'
    )
  );
