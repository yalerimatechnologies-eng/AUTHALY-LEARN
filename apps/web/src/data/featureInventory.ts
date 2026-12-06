// Honest plan: "built" means it exists in the app, "planned" means it does not exist yet.
// Test status is "sandbox" when I ran it against test data, never "live" until the owner has used it on the real site.
export type Status = 'built' | 'partial' | 'planned';
export type Tested = 'sandbox' | 'not tested';
export interface Feature { area: string; name: string; purpose: string; status: Status; tested: Tested; needs: string; permission: string }

type Row = [string, string, Status, Tested, string];
const area = (name: string, permission: string, needs: string, rows: Row[]): Feature[] =>
  rows.map(([n, purpose, status, tested, extra]) => ({ area: name, name: n, purpose, status, tested, needs: extra || needs, permission }));

export const FEATURES: Feature[] = [
  ...area('Owner security', 'owner', 'Supabase Auth', [
    ['Owner role in database', 'Only the database administrator can create it', 'built', 'sandbox', 'Migration 017'],
    ['Owner login', 'Email and password at /nexa-entry', 'built', 'sandbox', ''],
    ['Authenticator-app second step', 'Required before any owner data', 'built', 'sandbox', ''],
    ['Second-step setup', 'First-time QR enrolment', 'built', 'sandbox', ''],
    ['Session restore', 'Only with owner role and finished second step', 'built', 'sandbox', ''],
    ['Denied-entry record', 'Logs accounts that try the owner door', 'built', 'sandbox', 'Migration 017'],
    ['Recovery of a lost authenticator', 'Safe way back in', 'planned', 'not tested', 'Supabase dashboard today'],
    ['Re-enter password for risky actions', 'Extra check', 'planned', 'not tested', ''],
  ]),
  ...area('Dashboard and health', 'owner', 'Migration 017', [
    ['Skeleton loading', 'Placeholder layout while data loads', 'built', 'sandbox', ''],
    ['Student and teacher counts', 'Real totals', 'built', 'sandbox', ''],
    ['Students online now', 'From presence data, last 5 minutes', 'built', 'sandbox', ''],
    ['Live class status', 'Live or not, audio or video', 'built', 'sandbox', ''],
    ['Chat on or off', 'Current chat switch', 'built', 'sandbox', ''],
    ['Suspended and pending accounts', 'Counts', 'built', 'sandbox', ''],
    ['Error and failure report', 'Failed events in 24 hours', 'partial', 'sandbox', 'Only audit events so far'],
    ['Storage usage', 'Voice file space used', 'planned', 'not tested', ''],
  ]),
  ...area('Audit and IP history', 'owner', 'Migration 017', [
    ['Audit list', 'Newest events first', 'built', 'sandbox', ''],
    ['Search by action or email', 'Find events', 'built', 'sandbox', ''],
    ['Source IP address', 'Read by the server, not the browser', 'built', 'sandbox', ''],
    ['Paging', '50 per page', 'built', 'sandbox', ''],
    ['CSV export', 'For the owner only', 'built', 'sandbox', ''],
    ['Owner sign-in events', 'Login, logout, second-step results', 'built', 'sandbox', ''],
    ['Failed password attempts', 'Needs a server hook; the browser cannot record them safely', 'planned', 'not tested', 'Supabase Auth logs'],
    ['Teacher actions in the log', 'Deletions, role changes', 'partial', 'sandbox', 'Chat deletes already recorded'],
    ['Date range filter', 'Narrow the history', 'planned', 'not tested', ''],
    ['Retention policy', 'Automatic clean-up', 'planned', 'not tested', ''],
  ]),
  ...area('Students and users', 'owner', 'Profiles table', [
    ['Student directory', 'Search and list', 'planned', 'not tested', 'Teacher already has one'],
    ['Suspend and reinstate', 'Account status', 'partial', 'not tested', 'Teacher side exists'],
    ['Password reset help', 'Send reset email', 'planned', 'not tested', ''],
    ['Role assignment', 'Controlled changes', 'planned', 'not tested', ''],
    ['Bulk actions with preview', 'Safe mass changes', 'planned', 'not tested', ''],
    ['Student progress view', 'Attendance and quizzes', 'planned', 'not tested', ''],
  ]),
  ...area('Teachers and roles', 'owner', 'user_roles', [
    ['List teachers', 'Who has teacher access', 'partial', 'sandbox', 'Count only'],
    ['Add or remove a teacher', 'Controlled role change', 'planned', 'not tested', ''],
    ['Permission matrix', 'What each role can do', 'planned', 'not tested', ''],
  ]),
  ...area('Learning content', 'teacher', 'platform_config', [
    ['Materials', 'Lessons and files', 'built', 'sandbox', ''],
    ['Quizzes with timer and audience', 'Tests', 'built', 'sandbox', ''],
    ['Announcements', 'News to students', 'built', 'sandbox', ''],
    ['Courses', 'Grouped lessons', 'planned', 'not tested', ''],
    ['Assignments and grading', 'Homework', 'planned', 'not tested', ''],
    ['Certificates', 'Completion proof', 'planned', 'not tested', ''],
  ]),
  ...area('Live classes', 'teacher', 'WebRTC', [
    ['Live audio', 'Teacher speaks, students listen', 'built', 'sandbox', ''],
    ['Live video', 'Small classes', 'built', 'sandbox', ''],
    ['Raise hand and let speak', 'Student voice by permission', 'built', 'sandbox', ''],
    ['Attendance record', 'Counts classes joined', 'built', 'sandbox', ''],
    ['Relay server for hard networks', 'Needs a paid TURN service', 'planned', 'not tested', 'External service'],
    ['Class recording', 'Replay later', 'planned', 'not tested', ''],
  ]),
  ...area('Chat and voice', 'teacher and student', 'chat_messages', [
    ['Two-way chat', 'Teacher and student', 'built', 'sandbox', ''],
    ['Voice messages', 'Record, review, send', 'built', 'sandbox', ''],
    ['Quick replies', 'Word-matching suggestions', 'built', 'sandbox', ''],
    ['Delete and export', 'Permanent deletion, CSV download', 'built', 'sandbox', ''],
    ['Chat service health', 'Delivery problems report', 'planned', 'not tested', ''],
    ['Abuse reports', 'Student reports a message', 'planned', 'not tested', ''],
    ['Retention policy', 'Automatic message expiry', 'planned', 'not tested', ''],
  ]),
  ...area('Quran Hub', 'teacher and student', 'recitations', [
    ['Quran reader', 'Page by page text', 'built', 'sandbox', ''],
    ['Send recitation', 'Record for a teacher', 'built', 'sandbox', ''],
    ['Teacher feedback', 'Written reply', 'built', 'sandbox', ''],
    ['Tajweed colours', 'Rule colours on the text', 'planned', 'not tested', 'Next after owner batch 1'],
    ['Quran chat beside the page', 'Teacher and student chat while reading', 'planned', 'not tested', ''],
  ]),
  ...area('Notifications', 'all', 'notifications', [
    ['In-app alerts', 'Bell with history and delete', 'built', 'sandbox', ''],
    ['Push to phone', 'Alerts when the app is closed', 'planned', 'not tested', 'External service'],
  ]),
  ...area('Website studio', 'owner', 'New tables', [
    ['Theme colours', 'Validated colour settings', 'planned', 'not tested', ''],
    ['Logo replacement', 'Upload and publish', 'planned', 'not tested', ''],
    ['Text and section editing', 'Draft, preview, publish', 'planned', 'not tested', ''],
    ['Change history and rollback', 'Go back to any published version', 'built', 'sandbox', 'Migration 020'],
    ['Mobile, tablet, desktop preview', 'Responsive check', 'planned', 'not tested', ''],
  ]),
  ...area('Operations', 'owner', 'Hosting', [
    ['Maintenance notice', 'Banner at the top of student and teacher apps', 'built', 'sandbox', 'Migration 020'],
    ['Maintenance mode that blocks sign-in', 'Pause the app safely', 'planned', 'not tested', ''],
    ['Backups and recovery', 'Export and restore', 'planned', 'not tested', 'Supabase backups today'],
    ['Payments and subscriptions', 'Paid access', 'planned', 'not tested', 'External service'],
    ['Reports and analytics', 'Usage trends', 'planned', 'not tested', ''],
  ]),
  ...area('Appearance and publishing', 'owner', 'Migration 020', [
    ['Colour settings', 'Background, cards, text, borders, accent', 'built', 'sandbox', ''],
    ['Unreadable colours blocked', 'Database rejects low contrast text', 'built', 'sandbox', ''],
    ['Loading placeholder style', 'Colours, shine or pulse or still, speed', 'built', 'sandbox', ''],
    ['Card and button corners and shadow', 'Roundness and depth', 'built', 'sandbox', ''],
    ['Text size', '90% to 120% for the whole app', 'built', 'sandbox', ''],
    ['Student home headline', 'Editable text', 'built', 'sandbox', ''],
    ['Student home cards', 'Reorder and hide', 'built', 'sandbox', ''],
    ['Student menu names', 'Rename the six tabs', 'built', 'sandbox', ''],
    ['Draft, preview, publish', 'Save draft, preview on this page, publish with note', 'built', 'sandbox', ''],
    ['Restore original look', 'Loads original settings into the draft', 'built', 'sandbox', ''],
    ['Settings reach every device', 'Cached, checked on open and every 5 minutes', 'built', 'sandbox', 'Not yet seen on two real phones'],
    ['Change record with owner and time', 'Audit entries for save, publish, rollback', 'built', 'sandbox', ''],
    ['Teacher dashboard card editing', 'Reorder and hide teacher home cards', 'planned', 'not tested', ''],
    ['Dark theme colour editing', 'Owner colours for dark mode', 'planned', 'not tested', ''],
    ['Fonts and font families', 'Choose typefaces', 'planned', 'not tested', ''],
  ]),
];
