# Owner Maintenance Portal

Route: `/owner`. Access: `owner` role **and** a verified authenticator code, checked by the database.

## Setup
1. Run migrations 008 to 013 in order (013 needs 001, 002 and 008).
2. Supabase > Authentication > Users: make sure `autarhaltyta@gmail.com` exists and is confirmed,
   with a password only you know. Enable TOTP under Multi-Factor.
3. Run `supabase/owner/grant_owner.sql` and check that only your account is listed.
4. Open `/owner` and enrol your authenticator at once. Keep the setup key somewhere safe.

## Security notes
- Sessions end with the browser tab, or after 15 idle minutes (enforced by the page; set the
  server-side session limit in Supabase Auth settings if your plan offers it).
- Recovery: a lost authenticator or password is reset from the Supabase dashboard by whoever
  controls the project. Protect that dashboard login with two-factor too.
- Super Administrators cannot grant, change or remove the owner role through the app.

## Capability catalogue
Status: **Built** = code written; "SQL" = database behaviour covered by a local test.
Nothing here has been tested against the live project.

| ID | Capability | Permission | Status | Test |
|----|------------|-----------|--------|------|
| SEC-01 | Password sign-in | account | Built | screen render |
| SEC-02 | Authenticator enrolment and verification | owner | Built | manual |
| SEC-03 | Server-side owner check | owner + aal2 | Built | SQL |
| SEC-04 | Owner role protected from administrators | database | Built | SQL |
| SEC-05 | Idle sign-out (kept across refresh), tab-only session | owner | Built | manual |
| SEC-06 | Audit of sign-in, draft and publish | owner | Built | SQL (design) |
| OVR-01 | Account, content and message counts | owner + aal2 | Built | SQL |
| OVR-02 | Database response time | owner | Built | manual |
| OVR-03 | Migration status 008-013 | owner + aal2 | Built | SQL |
| OVR-04 | Recent audit entries | owner + aal2 | Built | SQL |
| DSG-01 | Accent, highlight, background colours | owner + aal2 | Built | SQL, render |
| DSG-02 | Card radius, text size, font | owner + aal2 | Built | SQL, render |
| DSG-03 | Preview before publishing | owner | Built | render |
| DSG-04 | Validation (format, range, contrast) | owner | Built | SQL (format, range) |
| DSG-05 | Draft, publish, version restore | owner + aal2 | Built | SQL |

15 capabilities. The full 600+ catalogue is **not written yet**; it grows with each approved batch.

Proposed next batch (not built): account search and suspension, instructor management, logo and
favicon upload, announcements editor, feature flags.
