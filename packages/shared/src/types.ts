// AUTHALY — Canonical Shared Types (Web + Mobile use same file)

export type UserRole = 'super_admin' | 'owner' | 'instructor' | 'student';
export type AssuranceLevel = 'aal1' | 'aal2';
export type AccountStatus = 'active' | 'suspended' | 'pending';

export interface Profile {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  status: AccountStatus;
  created_at: string;
  updated_at: string;
}

export interface UserRoleRow {
  user_id: string;
  role: UserRole;
  granted_at: string;
  granted_by: string | null;
}

export interface AuthContext {
  userId: string;
  email: string;
  roles: UserRole[];
  assurance: AssuranceLevel | null;
  profile: Profile | null;
}

// Learning domain placeholders — full schema lands in Steps 16-19
export interface Course {
  id: string;
  title: string;
  slug: string;
  description: string | null;
  is_published: boolean;
  is_paid: boolean;
  price_cents: number;
  created_by: string | null;
  created_at: string;
}
