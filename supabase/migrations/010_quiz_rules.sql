-- AUTHALY 010: server-enforced quiz timers, opening/closing times and attempt limits.
-- Requires 008. Additive and safe to run more than once. Deploy the web app with it.
BEGIN;

CREATE TABLE IF NOT EXISTS public.quiz_starts (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  quiz_id text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, quiz_id)
);
ALTER TABLE public.quiz_starts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.quiz_starts FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.open_quiz(p_quiz_id text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE q jsonb;
BEGIN
  IF NOT public.is_active_user() THEN RAISE EXCEPTION 'Account is not active'; END IF;
  SELECT x INTO q FROM public.config_list('live_learning_quizzes_v2') x
  WHERE x->>'id' = p_quiz_id AND x->>'isPublished' = 'true' LIMIT 1;
  IF q IS NULL THEN RAISE EXCEPTION 'Quiz is not available'; END IF;
  IF now() < NULLIF(q->>'opensAt','')::timestamptz THEN RAISE EXCEPTION 'Quiz is not open yet'; END IF;
  RETURN q;
END $$;
REVOKE ALL ON FUNCTION public.open_quiz(text) FROM PUBLIC, anon, authenticated;

-- Returns seconds left (null = untimed). Reopening keeps the original start time.
CREATE OR REPLACE FUNCTION public.start_quiz(p_quiz_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q jsonb := public.open_quiz(p_quiz_id);
  v_limit numeric; v_max int; v_close timestamptz; v_start timestamptz; v_end timestamptz;
BEGIN
  v_limit := COALESCE(NULLIF(q->>'timeLimitMinutes','')::numeric, 0);
  v_max := COALESCE(NULLIF(q->>'maxAttempts','')::int, 0);
  v_close := NULLIF(q->>'closesAt','')::timestamptz;
  IF now() >= v_close THEN RAISE EXCEPTION 'Quiz has closed'; END IF;

  SELECT started_at INTO v_start FROM public.quiz_starts
  WHERE user_id = auth.uid() AND quiz_id = p_quiz_id FOR UPDATE;
  -- An abandoned, expired start counts as a used attempt.
  IF v_start IS NOT NULL AND v_limit > 0 AND now() > v_start + v_limit * interval '1 minute' + interval '15 seconds' THEN
    INSERT INTO public.quiz_attempts (user_id, quiz_id, quiz_title, score, total)
    VALUES (auth.uid(), p_quiz_id, q->>'title', 0, jsonb_array_length(q->'questions'));
    DELETE FROM public.quiz_starts WHERE user_id = auth.uid() AND quiz_id = p_quiz_id;
    v_start := NULL;
    IF v_max > 0 AND (SELECT count(*) FROM public.quiz_attempts WHERE user_id = auth.uid() AND quiz_id = p_quiz_id) >= v_max THEN
      RETURN jsonb_build_object('blocked', 'Time ran out and no attempts remain');
    END IF;
  END IF;

  IF v_start IS NULL THEN
    IF v_max > 0 AND (SELECT count(*) FROM public.quiz_attempts WHERE user_id = auth.uid() AND quiz_id = p_quiz_id) >= v_max THEN
      RETURN jsonb_build_object('blocked', 'No attempts remaining');
    END IF;
    INSERT INTO public.quiz_starts (user_id, quiz_id) VALUES (auth.uid(), p_quiz_id)
    ON CONFLICT (user_id, quiz_id) DO NOTHING;
    SELECT started_at INTO v_start FROM public.quiz_starts WHERE user_id = auth.uid() AND quiz_id = p_quiz_id;
  END IF;

  IF v_limit > 0 THEN v_end := v_start + v_limit * interval '1 minute'; END IF;
  v_end := LEAST(v_end, v_close);  -- LEAST ignores nulls
  RETURN jsonb_build_object('secondsLeft',
    CASE WHEN v_end IS NULL THEN NULL ELSE GREATEST(0, floor(extract(epoch FROM v_end - now())))::int END);
END $$;

CREATE OR REPLACE FUNCTION public.submit_quiz(p_quiz_id text, p_answers jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q jsonb := public.open_quiz(p_quiz_id);
  v_limit numeric; v_close timestamptz; v_start timestamptz; v_score int; v_total int;
  grace constant interval := interval '15 seconds';
BEGIN
  v_limit := COALESCE(NULLIF(q->>'timeLimitMinutes','')::numeric, 0);
  v_close := NULLIF(q->>'closesAt','')::timestamptz;
  DELETE FROM public.quiz_starts WHERE user_id = auth.uid() AND quiz_id = p_quiz_id
  RETURNING started_at INTO v_start;
  IF v_start IS NULL THEN RAISE EXCEPTION 'Start the quiz before submitting'; END IF;
  IF now() > v_close + grace OR (v_limit > 0 AND now() > v_start + v_limit * interval '1 minute' + grace) THEN
    RAISE EXCEPTION 'Time is up. This submission was not accepted';
  END IF;
  SELECT count(*) FILTER (WHERE p_answers->>(t.x->>'id') = t.x->>'correctIndex'), count(*)
    INTO v_score, v_total FROM jsonb_array_elements(q->'questions') AS t(x);
  INSERT INTO public.quiz_attempts (user_id, quiz_id, quiz_title, score, total)
  VALUES (auth.uid(), p_quiz_id, q->>'title', v_score, v_total);
  UPDATE public.client_directory SET completed_quizzes =
    (SELECT count(DISTINCT quiz_id) FROM public.quiz_attempts WHERE user_id = auth.uid())
  WHERE auth_user_id = auth.uid();
  RETURN jsonb_build_object('score', v_score, 'total', v_total);
END $$;

COMMIT;
SELECT 'Quiz rules ready' AS result;
