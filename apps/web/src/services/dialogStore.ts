// The waiting line behind the Authaly dialog cards. No screen code lives here.
export type NoticeTone = 'info' | 'success' | 'warning' | 'error';

export type DialogRequest =
  | { kind: 'confirm'; id: number; title: string; message: string; confirmLabel: string; cancelLabel: string; tone: 'danger' | 'normal'; resolve: (ok: boolean) => void }
  | { kind: 'prompt'; id: number; title: string; message: string; placeholder: string; initial: string; confirmLabel: string; cancelLabel: string; maxLength: number; multiline: boolean; required: boolean; resolve: (text: string | null) => void }
  | { kind: 'notice'; id: number; title: string; message: string; tone: NoticeTone; okLabel: string; resolve: () => void };

const line: DialogRequest[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());

export const currentDialog = (): DialogRequest | null => line[0] ?? null;
export function pushDialog(req: DialogRequest): void { line.push(req); emit(); }
export function finishDialog(): void { line.shift(); emit(); }
export function subscribeDialogs(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }
