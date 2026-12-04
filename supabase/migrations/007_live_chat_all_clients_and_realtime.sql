-- Enable fast lookup for ALL_CLIENTS global broadcast messages and individual client threads
CREATE INDEX IF NOT EXISTS idx_chat_messages_created_at
  ON public.chat_messages (created_at ASC);

CREATE INDEX IF NOT EXISTS idx_chat_messages_sender_recipient
  ON public.chat_messages (sender_id, recipient_id, created_at ASC);
