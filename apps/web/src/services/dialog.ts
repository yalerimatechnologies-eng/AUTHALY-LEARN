// Authaly's own cards for questions and messages. They replace the browser's plain pop-ups (which show the website
// address and cannot be styled). Every function returns a promise, so it reads like the old confirm/prompt/alert:
//   if (!(await confirmDialog({ message: 'Delete this?', tone: 'danger' }))) return;
import { mountDialogHost } from '../components/DialogHost';
import { pushDialog, type NoticeTone } from './dialogStore';

let counter = 0;

export interface ConfirmOptions { title?: string; message: string; confirmLabel?: string; cancelLabel?: string; tone?: 'danger' | 'normal' }
export interface PromptOptions { title?: string; message?: string; placeholder?: string; initial?: string; confirmLabel?: string; cancelLabel?: string; maxLength?: number; multiline?: boolean; required?: boolean }
export interface NoticeOptions { title?: string; message: string; tone?: NoticeTone; okLabel?: string }

/** Resolves true when the person confirms, false when they cancel, press Escape or tap outside. */
export function confirmDialog(o: ConfirmOptions | string): Promise<boolean> {
  const x: ConfirmOptions = typeof o === 'string' ? { message: o } : o;
  return new Promise((resolve) => {
    mountDialogHost();
    pushDialog({ kind: 'confirm', id: (counter += 1), title: x.title ?? 'Are you sure?', message: x.message, confirmLabel: x.confirmLabel ?? 'Yes, continue', cancelLabel: x.cancelLabel ?? 'Cancel', tone: x.tone ?? 'normal', resolve });
  });
}

/** Resolves the written text (may be empty when not required), or null when the person cancels. */
export function promptDialog(o: PromptOptions): Promise<string | null> {
  return new Promise((resolve) => {
    mountDialogHost();
    pushDialog({ kind: 'prompt', id: (counter += 1), title: o.title ?? 'Write here', message: o.message ?? '', placeholder: o.placeholder ?? '', initial: o.initial ?? '', confirmLabel: o.confirmLabel ?? 'Continue', cancelLabel: o.cancelLabel ?? 'Cancel', maxLength: o.maxLength ?? 200, multiline: Boolean(o.multiline), required: Boolean(o.required), resolve });
  });
}

/** A message with one button. Resolves when it is closed. */
export function noticeDialog(o: NoticeOptions | string): Promise<void> {
  const x: NoticeOptions = typeof o === 'string' ? { message: o } : o;
  return new Promise((resolve) => {
    mountDialogHost();
    pushDialog({ kind: 'notice', id: (counter += 1), title: x.title ?? (x.tone === 'error' ? 'Something went wrong' : 'Please note'), message: x.message, tone: x.tone ?? 'info', okLabel: x.okLabel ?? 'OK', resolve });
  });
}
