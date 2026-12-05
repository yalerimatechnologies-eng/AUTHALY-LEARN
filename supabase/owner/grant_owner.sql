-- Run once, AFTER 013, in the Supabase SQL Editor, after the Owner account exists and is confirmed.
INSERT INTO public.user_roles (user_id, role)
SELECT id, 'owner'::public.user_role FROM auth.users
WHERE lower(email) = 'autarhaltyta@gmail.com' AND email_confirmed_at IS NOT NULL
ON CONFLICT (user_id, role) DO NOTHING;

-- Review: every account listed here has full Owner power. Only yours should appear.
SELECT u.email, u.created_at, u.email_confirmed_at, u.last_sign_in_at
FROM public.user_roles r JOIN auth.users u ON u.id = r.user_id WHERE r.role::text = 'owner';
