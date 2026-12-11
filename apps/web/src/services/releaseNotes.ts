// What changed in each version, in plain words. This is the page's own content. Add a new entry at the top for each release.
export interface Note { version: string; title: string; items: string[] }
export const RELEASE_NOTES: Note[] = [
  { version: '3.3.1', title: 'Classmates, groups, screen sharing and a better fit', items: [
    'Students can chat with each other and inside their groups. The administrator can switch it off for everyone, for one group or for one student.',
    'Messages you read are kept on your phone, and messages written without internet send by themselves when you are back online.',
    'In a live class the teacher can share their screen. The administrator decides whether students may share too.',
    'The notification list now opens right under the bell on every phone, tablet and computer.',
    'The app uses the whole screen on computers and fits phones in either direction.',
  ] },
  { version: '3.2.5', title: 'Big glass design', items: [
    'A bigger, softer frosted-glass look: rounded cards, larger buttons, easier-to-tap fields and rounder chat bubbles.',
    'Design updates can now reach the app without a new download.',
  ] },
  { version: '3.2.4', title: 'Release notes page', items: [
    'A new "What\'s new" page on our website lists what changed in every version.',
    'The download page always offers the newest build.',
    'Small tidy-ups in the teacher chat.',
  ] },
  { version: '3.2.1', title: 'Clearer voice and pictures in chat', items: [
    'Voice notes are recorded in higher quality and sound clearer and more natural.',
    'Choosing a photo or file now shows a preview and asks you to confirm before it is sent.',
    'Profile pictures show in chats, next to messages and in the teacher\'s student list.',
    'When a student raises a hand, the teacher sees it at once. The student hears back at once too.',
  ] },
  { version: '3.2.0', title: 'A new glass look', items: [
    'Every switch in the app is now a smooth glass switch.',
    'Choose your own chat background and message colours, separately.',
    'Choose your own glass colour.',
    'Pick an avatar or upload your own photo for your profile.',
  ] },
  { version: '3.1.9', title: 'Better calls from far away', items: [
    'Live video and voice now connect more reliably for people in other countries and on mobile networks.',
    'A call that connects but stays silent repairs itself.',
    'New chat messages arrive faster.',
  ] },
  { version: '3.1.8', title: 'Noise cancellation and files', items: [
    'Noise cancellation for live classes, with Off, On and Strong. It keeps room noise and a nearby phone out of the class.',
    'Voice notes record at a higher quality.',
    'Send photos and files in chat: pictures, PDF, Word, Excel, PowerPoint, text and zip files up to 10 MB.',
  ] },
  { version: '3.1.7', title: 'Stable live classes and your own branding', items: [
    'Students now stay in a live class through short network drops. The class shows "reconnecting" and recovers by itself.',
    'The Android Back button asks before leaving a live class.',
    'The owner can change the app name, logo and footer without a new build.',
    'Teachers can schedule classes that start by themselves, and students can ask for a class.',
    'More tools on the teaching board.',
  ] },
];
