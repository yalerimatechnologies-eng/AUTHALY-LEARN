-- AUTHALY 012: end an exam after the configured number of departures.
-- Requires 008 and 010. Additive and safe to run more than once.
BEGIN;

ALTER TABLE public.quiz_starts ADD COLUMN IF NOT EXISTS leaves integer NOT NULL DEFAULT 0;

-- Counts one departure. On reaching the quiz's maxLeaves, the server scores and
-- closes the attempt in the same transaction, so it cannot be continued.
CREATE OR REPLACE FUNCTION public.record_quiz_leave(p_quiz_id text, p_answers jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q jsonb := public.open_quiz(p_quiz_id); v_max int; v_leaves int;
BEGIN
  v_max := COALESCE(NULLIF(q->>'maxLeaves','')::int, 0);
  IF v_max <= 0 THEN RETURN jsonb_build_object('ended', false); END IF;
  UPDATE public.quiz_starts SET leaves = leaves + 1
  WHERE user_id = auth.uid() AND quiz_id = p_quiz_id RETURNING leaves INTO v_leaves;
  IF v_leaves IS NULL THEN RETURN jsonb_build_object('ended', false); END IF;
  IF v_leaves < v_max THEN
    RETURN jsonb_build_object('ended', false, 'remaining', v_max - v_leaves);
  END IF;
  RETURN public.submit_quiz(p_quiz_id, p_answers) || jsonb_build_object('ended', true);
END $$;

REVOKE ALL ON FUNCTION public.record_quiz_leave(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_quiz_leave(text, jsonb) TO authenticated;

COMMIT;
SELECT 'Exam leave rule ready' AS result;
