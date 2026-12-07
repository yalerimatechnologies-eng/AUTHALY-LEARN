-- AUTHALY 023: Free / Basic / Pro / Max plans and secure online payments (Paystack).
-- Needs 021. Safe to re-run. Adds only. Deletes nothing. No secret key is stored here.
-- Online payment stays OFF until the owner switches it on, so nobody can pay before the webhook is ready.
BEGIN;

-- 1. More plan levels (the old rule only allowed basic and pro)
ALTER TABLE public.plans DROP CONSTRAINT IF EXISTS plans_tier_check;
ALTER TABLE public.plans ADD CONSTRAINT plans_tier_check CHECK (tier IN ('free', 'basic', 'pro', 'max'));
ALTER TABLE public.plans ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0;
ALTER TABLE public.plans DROP CONSTRAINT IF EXISTS plans_features_check;
ALTER TABLE public.plans ADD CONSTRAINT plans_features_check CHECK (cardinality(features) <= 10);
ALTER TABLE public.subscriptions DROP CONSTRAINT IF EXISTS subscriptions_tier_check;

INSERT INTO public.plans (audience, tier, name, price_ngn, sort_order) VALUES
  ('client', 'free', 'Free', 0, 0), ('teacher', 'free', 'Free', 0, 0), ('client', 'max', 'Max', NULL, 3), ('teacher', 'max', 'Max', NULL, 3)
ON CONFLICT (audience, tier) DO NOTHING;
UPDATE public.plans SET sort_order = CASE tier WHEN 'free' THEN 0 WHEN 'basic' THEN 1 WHEN 'pro' THEN 2 ELSE 3 END;

-- Starting prices. Only filled where the owner has not set one, so the owner's edits are never overwritten.
UPDATE public.plans SET price_ngn = v.p FROM (VALUES
  ('client','basic',2000), ('client','pro',5000), ('client','max',10000),
  ('teacher','basic',5000), ('teacher','pro',10000), ('teacher','max',20000)) v(a, t, p)
WHERE plans.audience = v.a AND plans.tier = v.t AND plans.price_ngn IS NULL;

-- Starting benefit lists. Only filled where empty. The owner can edit every line later.
UPDATE public.plans SET features = v.f FROM (VALUES
  ('client','free', ARRAY['Join live classes','Read the Quran Hub','Text chat with your teacher','Light and dark theme']),
  ('client','basic', ARRAY['Everything in Free','Voice messages with speed control','Take quizzes and see your results','Join class groups']),
  ('client','pro', ARRAY['Everything in Basic','Class ring alert when your class starts','Attendance record and history','Two-step login protection']),
  ('client','max', ARRAY['Everything in Pro','Priority help from Authaly','Early access to new features']),
  ('teacher','free', ARRAY['Teacher profile and dashboard','Chat with your students']),
  ('teacher','basic', ARRAY['Everything in Free','Teach live classes and Quran sessions','Send voice messages to students','Create quizzes']),
  ('teacher','pro', ARRAY['Everything in Basic','Create class groups','Ring your students when class starts','Attendance records']),
  ('teacher','max', ARRAY['Everything in Pro','Priority help from Authaly','Early access to new teacher tools'])) v(a, t, f)
WHERE plans.audience = v.a AND plans.tier = v.t AND cardinality(plans.features) = 0;

-- 2. Payment settings: on/off switch and the PUBLIC key (a public key is meant to be visible)
ALTER TABLE public.payment_settings ADD COLUMN IF NOT EXISTS online_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE public.payment_settings ADD COLUMN IF NOT EXISTS paystack_public_key text NOT NULL DEFAULT '';
UPDATE public.payment_settings SET paystack_public_key = 'pk_live_90e043e689f212f66b5e7457b166cf9bc62545cd' WHERE id = 1 AND paystack_public_key = '';

-- 3. How each payment arrived, and a record of every webhook so the same payment is never counted twice
ALTER TABLE public.subscriptions ADD COLUMN IF NOT EXISTS provider text NOT NULL DEFAULT 'manual';
ALTER TABLE public.subscriptions ADD COLUMN IF NOT EXISTS paid_at timestamptz;
CREATE TABLE IF NOT EXISTS public.payment_events (
  event_key text PRIMARY KEY,
  reference text,
  outcome text NOT NULL,
  amount_kobo bigint,
  created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.payment_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.payment_events FROM anon, authenticated;

-- 4. What the plan screen needs (replaces the old version, adds online switch, public key, order)
CREATE OR REPLACE FUNCTION public.plans_and_status(p_audience text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  IF p_audience NOT IN ('client', 'teacher') THEN RAISE EXCEPTION 'Unknown plan group' USING ERRCODE = '22023'; END IF;
  IF p_audience = 'teacher' AND NOT public.is_teacher() THEN RAISE EXCEPTION 'Teachers only' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'plans', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', id, 'tier', tier, 'name', name, 'price', price_ngn, 'days', period_days, 'features', to_jsonb(features)) ORDER BY sort_order)
                       FROM public.plans WHERE audience = p_audience AND active), '[]'::jsonb),
    'instructions', (SELECT instructions FROM public.payment_settings WHERE id = 1),
    'online', (SELECT online_enabled AND paystack_public_key <> '' FROM public.payment_settings WHERE id = 1),
    'publicKey', (SELECT CASE WHEN online_enabled THEN paystack_public_key ELSE '' END FROM public.payment_settings WHERE id = 1),
    'email', (SELECT email FROM auth.users WHERE id = auth.uid()),
    'current', (SELECT jsonb_build_object('name', plan_name, 'tier', tier, 'endsAt', ends_at) FROM public.subscriptions
                WHERE user_id = auth.uid() AND audience = p_audience AND status = 'active' AND ends_at > now() ORDER BY ends_at DESC LIMIT 1),
    'pending', (SELECT jsonb_build_object('id', id, 'name', plan_name, 'amount', amount_ngn, 'reference', reference, 'at', created_at, 'provider', provider)
                FROM public.subscriptions WHERE user_id = auth.uid() AND audience = p_audience AND status = 'pending'),
    'history', COALESCE((SELECT jsonb_agg(jsonb_build_object('name', plan_name, 'amount', amount_ngn, 'status', status, 'reference', reference, 'at', created_at, 'endsAt', ends_at, 'note', decision_note) ORDER BY created_at DESC)
                         FROM (SELECT * FROM public.subscriptions WHERE user_id = auth.uid() AND audience = p_audience ORDER BY created_at DESC LIMIT 10) h), '[]'::jsonb));
END $$;

-- The plan a person is on right now ('free' when nothing is paid). Other features will use this to open or lock tools.
CREATE OR REPLACE FUNCTION public.my_plan_tier(p_audience text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT tier FROM public.subscriptions WHERE user_id = auth.uid() AND audience = p_audience AND status = 'active' AND ends_at > now()
                   ORDER BY CASE tier WHEN 'max' THEN 3 WHEN 'pro' THEN 2 WHEN 'basic' THEN 1 ELSE 0 END DESC, ends_at DESC LIMIT 1), 'free');
$$;

-- 5. Start an online payment. The price and the reference come from the database, never from the browser.
CREATE OR REPLACE FUNCTION public.payment_start(p_plan uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE pl public.plans%ROWTYPE; ref text; ps public.payment_settings%ROWTYPE; mail text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  SELECT * INTO ps FROM public.payment_settings WHERE id = 1;
  IF NOT ps.online_enabled OR ps.paystack_public_key = '' THEN RAISE EXCEPTION 'Online payment is not switched on yet.' USING ERRCODE = '22023'; END IF;
  SELECT * INTO pl FROM public.plans WHERE id = p_plan AND active;
  IF NOT FOUND THEN RAISE EXCEPTION 'That plan is not available.' USING ERRCODE = '22023'; END IF;
  IF pl.price_ngn IS NULL OR pl.price_ngn < 100 THEN RAISE EXCEPTION 'This plan has no price to pay.' USING ERRCODE = '22023'; END IF;
  IF pl.audience = 'teacher' AND NOT public.is_teacher() THEN RAISE EXCEPTION 'Teachers only' USING ERRCODE = '42501'; END IF;
  -- an old unpaid attempt is closed so a fresh reference can be used
  UPDATE public.subscriptions SET status = 'cancelled', decided_at = now() WHERE user_id = auth.uid() AND audience = pl.audience AND status = 'pending' AND paid_at IS NULL;
  ref := 'AUT-' || upper(substr(md5(random()::text || clock_timestamp()::text || auth.uid()::text), 1, 12));
  INSERT INTO public.subscriptions (user_id, plan_id, audience, tier, plan_name, amount_ngn, period_days, reference, provider)
  VALUES (auth.uid(), pl.id, pl.audience, pl.tier, pl.name, pl.price_ngn, pl.period_days, ref, 'paystack');
  SELECT email INTO mail FROM auth.users WHERE id = auth.uid();
  RETURN jsonb_build_object('reference', ref, 'amountKobo', pl.price_ngn::bigint * 100, 'email', mail, 'publicKey', ps.paystack_public_key, 'plan', pl.name);
END $$;

-- 6. Called ONLY by the webhook function with the service credential kept inside Supabase.
-- It trusts nothing: reference must exist, amount must match exactly, and one payment can only count once.
CREATE OR REPLACE FUNCTION public.payment_confirm_online(p_reference text, p_amount_kobo bigint, p_currency text, p_event_key text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.subscriptions%ROWTYPE; base timestamptz; out_ text;
BEGIN
  IF p_event_key IS NULL OR length(p_event_key) < 3 THEN RETURN 'bad_event'; END IF;
  IF EXISTS (SELECT 1 FROM public.payment_events WHERE event_key = p_event_key) THEN RETURN 'duplicate'; END IF;
  SELECT * INTO s FROM public.subscriptions WHERE reference = p_reference AND provider = 'paystack' FOR UPDATE;
  IF NOT FOUND THEN out_ := 'unknown_reference';
  ELSIF s.status = 'active' OR s.paid_at IS NOT NULL THEN out_ := 'already_paid';
  ELSIF s.status NOT IN ('pending', 'cancelled') THEN out_ := 'not_payable';
  ELSIF upper(COALESCE(p_currency, '')) <> 'NGN' OR p_amount_kobo IS DISTINCT FROM s.amount_ngn::bigint * 100 THEN out_ := 'amount_mismatch';
  ELSE
    SELECT COALESCE(max(ends_at), now()) INTO base FROM public.subscriptions
      WHERE user_id = s.user_id AND audience = s.audience AND status = 'active' AND ends_at > now();
    UPDATE public.subscriptions SET status = 'active', paid_at = now(), starts_at = base, ends_at = base + s.period_days * interval '1 day',
      decided_at = now(), decision_note = 'Paid online' WHERE id = s.id;
    out_ := 'activated';
  END IF;
  INSERT INTO public.payment_events (event_key, reference, outcome, amount_kobo) VALUES (p_event_key, p_reference, out_, p_amount_kobo) ON CONFLICT DO NOTHING;
  RETURN out_;
END $$;

-- 7. Owner: on/off switch and public key; payment list shows how it was paid
CREATE OR REPLACE FUNCTION public.owner_online_payment_save(p_enabled boolean, p_public_key text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT COALESCE(public.is_owner(), false) THEN RAISE EXCEPTION 'Owner verification required' USING ERRCODE = '42501'; END IF;
  IF btrim(COALESCE(p_public_key, '')) !~ '^pk_(live|test)_[A-Za-z0-9]{20,80}$' THEN RAISE EXCEPTION 'That is not a public key. It must start with pk_live_ or pk_test_.' USING ERRCODE = '22023'; END IF;
  UPDATE public.payment_settings SET online_enabled = COALESCE(p_enabled, false), paystack_public_key = btrim(p_public_key) WHERE id = 1;
  PERFORM public.audit_event('owner.payment.online', 'payment_settings', jsonb_build_object('enabled', p_enabled));
END $$;

CREATE OR REPLACE FUNCTION public.owner_plans_get()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT COALESCE(public.is_owner(), false) THEN RAISE EXCEPTION 'Owner verification required' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'plans', (SELECT jsonb_agg(jsonb_build_object('id', id, 'audience', audience, 'tier', tier, 'name', name, 'price', price_ngn, 'days', period_days, 'features', to_jsonb(features), 'active', active) ORDER BY audience, sort_order) FROM public.plans),
    'instructions', (SELECT instructions FROM public.payment_settings WHERE id = 1),
    'online', (SELECT online_enabled FROM public.payment_settings WHERE id = 1),
    'publicKey', (SELECT paystack_public_key FROM public.payment_settings WHERE id = 1),
    'recent', COALESCE((SELECT jsonb_agg(jsonb_build_object('reference', reference, 'outcome', outcome, 'at', created_at) ORDER BY created_at DESC)
                        FROM (SELECT * FROM public.payment_events ORDER BY created_at DESC LIMIT 10) e), '[]'::jsonb));
END $$;

REVOKE ALL ON FUNCTION public.plans_and_status(text), public.my_plan_tier(text), public.payment_start(uuid),
  public.payment_confirm_online(text, bigint, text, text), public.owner_online_payment_save(boolean, text), public.owner_plans_get() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.plans_and_status(text), public.my_plan_tier(text), public.payment_start(uuid),
  public.owner_online_payment_save(boolean, text), public.owner_plans_get() TO authenticated;
DO $$ BEGIN
  IF to_regrole('service_role') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION public.payment_confirm_online(text, bigint, text, text) TO service_role;
  END IF;
END $$;
NOTIFY pgrst, 'reload schema';
COMMIT;
SELECT 'Authaly database is ready (version 23, plans and online payments)' AS result;
