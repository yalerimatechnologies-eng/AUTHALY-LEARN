-- AUTHALY 019: class groups. The administrator creates groups and adds students. Needs 018. Safe to re-run. Deletes nothing.
BEGIN;

CREATE TABLE IF NOT EXISTS public.class_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 60),
  class_name text NOT NULL DEFAULT '' CHECK (length(class_name) <= 60),
  level text NOT NULL DEFAULT '' CHECK (length(level) <= 40),
  capacity int NOT NULL DEFAULT 30 CHECK (capacity BETWEEN 1 AND 1000),
  color text NOT NULL DEFAULT '#0055FF' CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
  template text NOT NULL DEFAULT 'classic' CHECK (template IN ('classic', 'glass', 'bold', 'minimal', 'night')),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS public.class_group_members (
  group_id uuid NOT NULL REFERENCES public.class_groups(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, user_id));
CREATE INDEX IF NOT EXISTS idx_class_group_members_user ON public.class_group_members(user_id);

ALTER TABLE public.class_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_group_members ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.class_groups, public.class_group_members FROM anon, authenticated;

-- Create or change a group, and set exactly who is in it. Administrator with 2FA only.
CREATE OR REPLACE FUNCTION public.group_save(p_id uuid, p_name text, p_class text, p_level text,
  p_capacity int, p_color text, p_template text, p_members uuid[])
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE gid uuid := p_id; wanted uuid[] := COALESCE(p_members, '{}'::uuid[]);
BEGIN
  IF NOT COALESCE(public.is_admin_aal2(), false) THEN RAISE EXCEPTION 'Administrator verification required' USING ERRCODE = '42501'; END IF;
  IF cardinality(wanted) > p_capacity THEN RAISE EXCEPTION 'This group holds only % students', p_capacity; END IF;
  IF gid IS NULL THEN
    INSERT INTO public.class_groups (name, class_name, level, capacity, color, template, created_by)
    VALUES (btrim(p_name), COALESCE(p_class, ''), COALESCE(p_level, ''), p_capacity, p_color, p_template, auth.uid())
    RETURNING id INTO gid;
  ELSE
    UPDATE public.class_groups SET name = btrim(p_name), class_name = COALESCE(p_class, ''), level = COALESCE(p_level, ''),
      capacity = p_capacity, color = p_color, template = p_template WHERE id = gid;
    IF NOT FOUND THEN RAISE EXCEPTION 'Group not found'; END IF;
  END IF;
  DELETE FROM public.class_group_members WHERE group_id = gid AND NOT (user_id = ANY (wanted));
  INSERT INTO public.class_group_members (group_id, user_id)
  SELECT gid, u FROM unnest(wanted) AS u WHERE EXISTS (SELECT 1 FROM auth.users a WHERE a.id = u)
  ON CONFLICT DO NOTHING;
  RETURN gid;
END $$;

CREATE OR REPLACE FUNCTION public.group_delete(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT COALESCE(public.is_admin_aal2(), false) THEN RAISE EXCEPTION 'Administrator verification required' USING ERRCODE = '42501'; END IF;
  DELETE FROM public.class_groups WHERE id = p_id;
END $$;

-- Administrator: every group with its members.
CREATE OR REPLACE FUNCTION public.admin_groups()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN COALESCE(public.is_admin_aal2(), false) THEN COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'className', g.class_name, 'level', g.level,
      'capacity', g.capacity, 'color', g.color, 'template', g.template,
      'members', COALESCE((SELECT jsonb_agg(m.user_id) FROM public.class_group_members m WHERE m.group_id = g.id), '[]'::jsonb))
      ORDER BY g.created_at DESC) FROM public.class_groups g), '[]'::jsonb)
  ELSE '[]'::jsonb END;
$$;

-- Student: only the groups they belong to.
CREATE OR REPLACE FUNCTION public.my_groups()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN public.is_active_user() THEN COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'className', g.class_name, 'level', g.level,
      'color', g.color, 'template', g.template,
      'count', (SELECT count(*) FROM public.class_group_members c WHERE c.group_id = g.id))
      ORDER BY g.created_at DESC)
    FROM public.class_groups g JOIN public.class_group_members m ON m.group_id = g.id AND m.user_id = auth.uid()), '[]'::jsonb)
  ELSE '[]'::jsonb END;
$$;

REVOKE ALL ON FUNCTION public.group_save(uuid, text, text, text, int, text, text, uuid[]), public.group_delete(uuid),
  public.admin_groups(), public.my_groups() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.group_save(uuid, text, text, text, int, text, text, uuid[]), public.group_delete(uuid),
  public.admin_groups(), public.my_groups() TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
SELECT 'Authaly database is ready (version 20, class groups)' AS result;
