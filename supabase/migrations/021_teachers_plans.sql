-- AUTHALY 021: teacher applications, Basic and Pro plans, payment requests. Needs 020. Safe to re-run. Deletes nothing.
-- Teachers apply; the owner or an administrator approves. Roles are NOT changed by this file.
-- Payments are confirmed by the owner. No payment company is connected yet, so nothing here pretends a card was charged.
BEGIN;

CREATE TABLE IF NOT EXISTS public.teacher_applications (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL CHECK (length(btrim(full_name)) BETWEEN 2 AND 80),
  phone text NOT NULL CHECK (length(btrim(phone)) BETWEEN 6 AND 20),
  subject text NOT NULL CHECK (length(btrim(subject)) BETWEEN 2 AND 80),
  bio text NOT NULL DEFAULT '' CHECK (length(bio) <= 500),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid);

CREATE TABLE IF NOT EXISTS public.plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  audience text NOT NULL CHECK (audience IN ('client', 'teacher')),
  tier text NOT NULL CHECK (tier IN ('basic', 'pro')),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 40),
  price_ngn integer CHECK (price_ngn IS NULL OR price_ngn BETWEEN 0 AND 100000000),
  period_days integer NOT NULL DEFAULT 30 CHECK (period_days BETWEEN 1 AND 366),
  features text[] NOT NULL DEFAULT '{}' CHECK (cardinality(features) <= 8),
  active boolean NOT NULL DEFAULT true,
  UNIQUE (audience, tier));
-- Prices start empty on purpose: the owner sets them. Nobody can pay for a plan that has no price.
INSERT INTO public.plans (audience, tier, name) VALUES
  ('client', 'basic', 'Basic'), ('client', 'pro', 'Pro'), ('teacher', 'basic', 'Basic'), ('teacher', 'pro', 'Pro')
ON CONFLICT (audience, tier) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.payment_settings (
  id integer PRIMARY KEY CHECK (id = 1),
  instructions text NOT NULL DEFAULT '' CHECK (length(instructions) <= 800));
INSERT INTO public.payment_settings (id) VALUES (1) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_id uuid REFERENCES public.plans(id) ON DELETE SET NULL,
  audience text NOT NULL, tier text NOT NULL, plan_name text NOT NULL,
  amount_ngn integer NOT NULL, period_days integer NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'rejected', 'cancelled')),
  reference text NOT NULL UNIQUE,
  payer_note text CHECK (payer_note IS NULL OR length(payer_note) <= 200),
  decision_note text CHECK (decision_note IS NULL OR length(decision_note) <= 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz, decided_by uuid,
  starts_at timestamptz, ends_at timestamptz);
CREATE UNIQUE INDEX IF NOT EXISTS uq_subscription_one_pending ON public.subscriptions (user_id, audience) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_subscriptions_user ON public.subscriptions (user_id, created_at DESC);

ALTER TABLE public.teacher_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.teacher_applications, public.plans, public.payment_settings, public.subscriptions FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.audit_event(p_action text, p_target text, p_detail jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE h text := nullif(current_setting('request.headers', true), '');
BEGIN
  INSERT INTO public.audit_logs (actor_id, actor_email, action, target_resource, payload, ip_address, user_agent, outcome)
  SELECT auth.uid(), u.email, p_action, p_target, p_detail, public.request_ip(), left(COALESCE((h::json) ->> 'user-agent', ''), 200), 'success'
  FROM auth.users u WHERE u.id = auth.uid();
END $$;

CREATE OR REPLACE FUNCTION public.is_teacher()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.teacher_applications WHERE user_id = auth.uid() AND status = 'approved');
$$;

CREATE OR REPLACE FUNCTION public.can_decide()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(public.is_owner(), false) OR COALESCE(public.is_admin_aal2(), false);
$$;

-- ---- Teachers ----
CREATE OR REPLACE FUNCTION public.teacher_apply(p_name text, p_phone text, p_subject text, p_bio text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cur text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  SELECT status INTO cur FROM public.teacher_applications WHERE user_id = auth.uid();
  IF cur = 'approved' THEN RAISE EXCEPTION 'You are already approved.' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.teacher_applications (user_id, full_name, phone, subject, bio)
  VALUES (auth.uid(), btrim(p_name), btrim(p_phone), btrim(p_subject), COALESCE(left(p_bio, 500), ''))
  ON CONFLICT (user_id) DO UPDATE SET full_name = EXCLUDED.full_name, phone = EXCLUDED.phone, subject = EXCLUDED.subject,
    bio = EXCLUDED.bio, status = 'pending', created_at = now(), decided_at = NULL, decided_by = NULL;
  RETURN 'pending';
END $$;

CREATE OR REPLACE FUNCTION public.my_teacher_status()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT jsonb_build_object('status', status, 'fullName', full_name, 'phone', phone, 'subject', subject, 'bio', bio)
                   FROM public.teacher_applications WHERE user_id = auth.uid()), jsonb_build_object('status', 'none'));
$$;

CREATE OR REPLACE FUNCTION public.teacher_update_profile(p_phone text, p_subject text, p_bio text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_teacher() THEN RAISE EXCEPTION 'Teachers only' USING ERRCODE = '42501'; END IF;
  UPDATE public.teacher_applications SET phone = btrim(p_phone), subject = btrim(p_subject), bio = COALESCE(left(p_bio, 500), '')
  WHERE user_id = auth.uid();
END $$;

CREATE OR REPLACE FUNCTION public.admin_teacher_applications(p_status text DEFAULT 'pending')
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.can_decide() THEN RAISE EXCEPTION 'Owner or administrator verification required' USING ERRCODE = '42501'; END IF;
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('userId', t.user_id, 'email', u.email, 'fullName', t.full_name, 'phone', t.phone,
      'subject', t.subject, 'bio', t.bio, 'status', t.status, 'at', t.created_at) ORDER BY t.created_at DESC)
    FROM public.teacher_applications t JOIN auth.users u ON u.id = t.user_id
    WHERE p_status = 'all' OR t.status = p_status), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.teacher_decide(p_user uuid, p_approve boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.can_decide() THEN RAISE EXCEPTION 'Owner or administrator verification required' USING ERRCODE = '42501'; END IF;
  IF p_user = auth.uid() THEN RAISE EXCEPTION 'You cannot decide your own application.' USING ERRCODE = '42501'; END IF;
  UPDATE public.teacher_applications SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
    decided_at = now(), decided_by = auth.uid() WHERE user_id = p_user;
  IF NOT FOUND THEN RAISE EXCEPTION 'Application not found.' USING ERRCODE = '22023'; END IF;
  PERFORM public.audit_event(CASE WHEN p_approve THEN 'teacher.approved' ELSE 'teacher.rejected' END, 'teacher_application', jsonb_build_object('user', p_user));
END $$;

-- ---- Plans and payments ----
CREATE OR REPLACE FUNCTION public.plans_and_status(p_audience text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  IF p_audience NOT IN ('client', 'teacher') THEN RAISE EXCEPTION 'Unknown plan group' USING ERRCODE = '22023'; END IF;
  IF p_audience = 'teacher' AND NOT public.is_teacher() THEN RAISE EXCEPTION 'Teachers only' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'plans', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', id, 'tier', tier, 'name', name, 'price', price_ngn, 'days', period_days, 'features', to_jsonb(features)) ORDER BY tier)
                       FROM public.plans WHERE audience = p_audience AND active), '[]'::jsonb),
    'instructions', (SELECT instructions FROM public.payment_settings WHERE id = 1),
    'current', (SELECT jsonb_build_object('name', plan_name, 'tier', tier, 'endsAt', ends_at) FROM public.subscriptions
                WHERE user_id = auth.uid() AND audience = p_audience AND status = 'active' AND ends_at > now() ORDER BY ends_at DESC LIMIT 1),
    'pending', (SELECT jsonb_build_object('id', id, 'name', plan_name, 'amount', amount_ngn, 'reference', reference, 'at', created_at)
                FROM public.subscriptions WHERE user_id = auth.uid() AND audience = p_audience AND status = 'pending'),
    'history', COALESCE((SELECT jsonb_agg(jsonb_build_object('name', plan_name, 'amount', amount_ngn, 'status', status, 'reference', reference, 'at', created_at, 'endsAt', ends_at, 'note', decision_note) ORDER BY created_at DESC)
                         FROM (SELECT * FROM public.subscriptions WHERE user_id = auth.uid() AND audience = p_audience ORDER BY created_at DESC LIMIT 10) h), '[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.subscription_request(p_plan uuid, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE pl public.plans%ROWTYPE; ref text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  SELECT * INTO pl FROM public.plans WHERE id = p_plan AND active;
  IF NOT FOUND THEN RAISE EXCEPTION 'That plan is not available.' USING ERRCODE = '22023'; END IF;
  IF pl.price_ngn IS NULL THEN RAISE EXCEPTION 'The price for this plan is not set yet.' USING ERRCODE = '22023'; END IF;
  IF pl.audience = 'teacher' AND NOT public.is_teacher() THEN RAISE EXCEPTION 'Teachers only' USING ERRCODE = '42501'; END IF;
  IF EXISTS (SELECT 1 FROM public.subscriptions WHERE user_id = auth.uid() AND audience = pl.audience AND status = 'pending') THEN
    RAISE EXCEPTION 'You already have a payment waiting for confirmation.' USING ERRCODE = '22023';
  END IF;
  ref := 'AUT-' || upper(substr(md5(random()::text || clock_timestamp()::text || auth.uid()::text), 1, 8));
  INSERT INTO public.subscriptions (user_id, plan_id, audience, tier, plan_name, amount_ngn, period_days, reference, payer_note)
  VALUES (auth.uid(), pl.id, pl.audience, pl.tier, pl.name, pl.price_ngn, pl.period_days, ref, left(NULLIF(btrim(COALESCE(p_note, '')), ''), 200));
  RETURN jsonb_build_object('reference', ref, 'amount', pl.price_ngn);
END $$;

CREATE OR REPLACE FUNCTION public.subscription_cancel_pending(p_audience text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  UPDATE public.subscriptions SET status = 'cancelled', decided_at = now() WHERE user_id = auth.uid() AND audience = p_audience AND status = 'pending';
END $$;

CREATE OR REPLACE FUNCTION public.admin_subscriptions(p_status text DEFAULT 'pending')
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT COALESCE(public.is_owner(), false) THEN RAISE EXCEPTION 'Owner verification required' USING ERRCODE = '42501'; END IF;
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'email', u.email, 'audience', s.audience, 'plan', s.plan_name, 'amount', s.amount_ngn,
      'reference', s.reference, 'payerNote', s.payer_note, 'status', s.status, 'at', s.created_at, 'endsAt', s.ends_at) ORDER BY s.created_at DESC)
    FROM (SELECT * FROM public.subscriptions WHERE p_status = 'all' OR status = p_status ORDER BY created_at DESC LIMIT 100) s
    JOIN auth.users u ON u.id = s.user_id), '[]'::jsonb);
END $$;

-- The owner confirms a payment only after seeing the money arrive. Confirming adds the plan period; early renewals stack.
CREATE OR REPLACE FUNCTION public.subscription_decide(p_id uuid, p_approve boolean, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.subscriptions%ROWTYPE; base timestamptz;
BEGIN
  IF NOT COALESCE(public.is_owner(), false) THEN RAISE EXCEPTION 'Owner verification required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.subscriptions WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR s.status <> 'pending' THEN RAISE EXCEPTION 'This payment is not waiting.' USING ERRCODE = '22023'; END IF;
  IF p_approve THEN
    SELECT COALESCE(max(ends_at), now()) INTO base FROM public.subscriptions
      WHERE user_id = s.user_id AND audience = s.audience AND status = 'active' AND ends_at > now();
    UPDATE public.subscriptions SET status = 'active', starts_at = base, ends_at = base + s.period_days * interval '1 day',
      decided_at = now(), decided_by = auth.uid(), decision_note = left(NULLIF(btrim(COALESCE(p_note, '')), ''), 200) WHERE id = p_id;
  ELSE
    UPDATE public.subscriptions SET status = 'rejected', decided_at = now(), decided_by = auth.uid(),
      decision_note = left(NULLIF(btrim(COALESCE(p_note, '')), ''), 200) WHERE id = p_id;
  END IF;
  PERFORM public.audit_event(CASE WHEN p_approve THEN 'payment.confirmed' ELSE 'payment.rejected' END, 'subscription',
    jsonb_build_object('id', p_id, 'reference', s.reference, 'amount', s.amount_ngn));
END $$;

CREATE OR REPLACE FUNCTION public.owner_plans_get()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT COALESCE(public.is_owner(), false) THEN RAISE EXCEPTION 'Owner verification required' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'plans', (SELECT jsonb_agg(jsonb_build_object('id', id, 'audience', audience, 'tier', tier, 'name', name, 'price', price_ngn, 'days', period_days, 'features', to_jsonb(features), 'active', active) ORDER BY audience, tier) FROM public.plans),
    'instructions', (SELECT instructions FROM public.payment_settings WHERE id = 1));
END $$;

CREATE OR REPLACE FUNCTION public.owner_plan_save(p_id uuid, p_name text, p_price integer, p_days integer, p_features text[], p_active boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT COALESCE(public.is_owner(), false) THEN RAISE EXCEPTION 'Owner verification required' USING ERRCODE = '42501'; END IF;
  IF p_features IS NOT NULL AND EXISTS (SELECT 1 FROM unnest(p_features) f WHERE length(btrim(f)) NOT BETWEEN 1 AND 80 OR f ~ '[<>]') THEN
    RAISE EXCEPTION 'Each benefit must be 1 to 80 letters, without < or >.' USING ERRCODE = '22023';
  END IF;
  IF p_name ~ '[<>]' THEN RAISE EXCEPTION 'The plan name cannot contain < or >.' USING ERRCODE = '22023'; END IF;
  UPDATE public.plans SET name = btrim(p_name), price_ngn = p_price, period_days = p_days, features = COALESCE(p_features, '{}'), active = p_active WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Plan not found.' USING ERRCODE = '22023'; END IF;
  PERFORM public.audit_event('owner.plan.save', 'plans', jsonb_build_object('id', p_id, 'price', p_price));
END $$;

CREATE OR REPLACE FUNCTION public.owner_payment_instructions_save(p_text text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT COALESCE(public.is_owner(), false) THEN RAISE EXCEPTION 'Owner verification required' USING ERRCODE = '42501'; END IF;
  IF p_text ~ '[<>]' THEN RAISE EXCEPTION 'The instructions cannot contain < or >.' USING ERRCODE = '22023'; END IF;
  UPDATE public.payment_settings SET instructions = left(COALESCE(p_text, ''), 800) WHERE id = 1;
  PERFORM public.audit_event('owner.payment.instructions', 'payment_settings', '{}'::jsonb);
END $$;

REVOKE ALL ON FUNCTION public.audit_event(text, text, jsonb), public.is_teacher(), public.can_decide(),
  public.teacher_apply(text, text, text, text), public.my_teacher_status(), public.teacher_update_profile(text, text, text),
  public.admin_teacher_applications(text), public.teacher_decide(uuid, boolean), public.plans_and_status(text),
  public.subscription_request(uuid, text), public.subscription_cancel_pending(text), public.admin_subscriptions(text),
  public.subscription_decide(uuid, boolean, text), public.owner_plans_get(),
  public.owner_plan_save(uuid, text, integer, integer, text[], boolean), public.owner_payment_instructions_save(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_teacher(), public.teacher_apply(text, text, text, text), public.my_teacher_status(),
  public.teacher_update_profile(text, text, text), public.admin_teacher_applications(text), public.teacher_decide(uuid, boolean),
  public.plans_and_status(text), public.subscription_request(uuid, text), public.subscription_cancel_pending(text),
  public.admin_subscriptions(text), public.subscription_decide(uuid, boolean, text), public.owner_plans_get(),
  public.owner_plan_save(uuid, text, integer, integer, text[], boolean), public.owner_payment_instructions_save(text) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
SELECT 'Authaly database is ready (version 22, teachers and plans)' AS result;
