import { getSupabaseClient } from './authService';

export type Audience = 'client' | 'teacher';
export interface Plan { id: string; tier: 'free' | 'basic' | 'pro' | 'max'; name: string; price: number | null; days: number; features: string[] }
export interface PlanStatus {
  plans: Plan[];
  instructions: string;
  online?: boolean;
  publicKey?: string;
  email?: string;
  current: { name: string; tier: string; endsAt: string } | null;
  pending: { id: string; name: string; amount: number; reference: string; at: string; provider: string } | null;
  history: Array<{ name: string; amount: number; status: string; reference: string; at: string; endsAt: string | null; note: string | null }>;
}
export interface TeacherStatus { status: 'none' | 'pending' | 'approved' | 'rejected'; fullName?: string; phone?: string; subject?: string; bio?: string }
export interface OwnerPlan extends Plan { audience: Audience; active: boolean }
export interface PaymentRow { id: string; email: string; audience: Audience; plan: string; amount: number; reference: string; payerNote: string | null; status: string; at: string; endsAt: string | null }
export interface ApplicationRow { userId: string; email: string; fullName: string; phone: string; subject: string; bio: string; status: string; at: string }

function db() {
  const { client, configError } = getSupabaseClient();
  if (!client) throw new Error(configError ?? 'Supabase is not configured.');
  return client;
}
async function call<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await db().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export const plansAndStatus = (audience: Audience) => call<PlanStatus>('plans_and_status', { p_audience: audience });
export const requestPlan = (plan: string, note: string) => call<{ reference: string; amount: number }>('subscription_request', { p_plan: plan, p_note: note || null });
export const paymentStart = (plan: string) => call<{ reference: string; amountKobo: number; email: string; publicKey: string; plan: string }>('payment_start', { p_plan: plan });
export const cancelPending = (audience: Audience) => call<void>('subscription_cancel_pending', { p_audience: audience });

export const myTeacherStatus = () => call<TeacherStatus>('my_teacher_status');
export const teacherApply = (name: string, phone: string, subject: string, bio: string) => call<string>('teacher_apply', { p_name: name, p_phone: phone, p_subject: subject, p_bio: bio });
export const teacherUpdateProfile = (phone: string, subject: string, bio: string) => call<void>('teacher_update_profile', { p_phone: phone, p_subject: subject, p_bio: bio });

export const adminSubscriptions = (status: string) => call<PaymentRow[]>('admin_subscriptions', { p_status: status });
export const subscriptionDecide = (id: string, approve: boolean, note: string) => call<void>('subscription_decide', { p_id: id, p_approve: approve, p_note: note || null });
export const ownerPlansGet = () => call<{ plans: OwnerPlan[]; instructions: string; online: boolean; publicKey: string; recent: Array<{ reference: string; outcome: string; at: string }> }>('owner_plans_get');
export const ownerPlanSave = (p: { id: string; name: string; price: number | null; days: number; features: string[]; active: boolean }) =>
  call<void>('owner_plan_save', { p_id: p.id, p_name: p.name, p_price: p.price, p_days: p.days, p_features: p.features, p_active: p.active });
export const ownerOnlineSave = (enabled: boolean, publicKey: string) => call<void>('owner_online_payment_save', { p_enabled: enabled, p_public_key: publicKey });
export const ownerInstructionsSave = (text: string) => call<void>('owner_payment_instructions_save', { p_text: text });
export const adminTeacherApplications = (status: string) => call<ApplicationRow[]>('admin_teacher_applications', { p_status: status });
export const teacherDecide = (user: string, approve: boolean) => call<void>('teacher_decide', { p_user: user, p_approve: approve });

export const naira = (n: number) => `₦${n.toLocaleString('en-NG')}`;
