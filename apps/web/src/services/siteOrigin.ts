// In the Android app the page origin is https://localhost, which is useless in an email link.
// Use the real website address there.
export const PRODUCTION_URL = 'https://authaly-learn-yalerima-2026.web.app';
export function siteOrigin(): string {
  const o = window.location.origin;
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o) && !import.meta.env.DEV ? PRODUCTION_URL : o;
}
