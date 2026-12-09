// Photos and files in chat. The server checks the same rules again, so these only give a clear message early.
export const FILE_BUCKET = 'chat-files';
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

const TYPES: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', pdf: 'application/pdf', txt: 'text/plain', zip: 'application/zip',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};
const ALLOWED = new Set(Object.values(TYPES));
export const ACCEPT = Object.keys(TYPES).map((e) => `.${e}`).join(',') + ',image/*';

export const isImage = (mime?: string) => Boolean(mime && mime.startsWith('image/'));

/** The type to store. Uses the file's own type and falls back to its ending, because some phones leave the type empty. */
export function mimeOf(file: { name: string; type: string }): string {
  if (ALLOWED.has(file.type)) return file.type;
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return TYPES[ext] ?? '';
}

export function fileProblem(file: { name: string; size: number; type: string }): string | null {
  if (!mimeOf(file)) return 'This kind of file cannot be sent. Use a photo, PDF, Word, Excel, PowerPoint, text or zip file.';
  if (file.size < 1) return 'That file is empty.';
  if (file.size > MAX_FILE_BYTES) return `That file is ${(file.size / 1048576).toFixed(1)} MB. The limit is 10 MB.`;
  return null;
}

/** A name that is safe to show and to store: no slashes, no angle brackets, no hidden characters, at most 100 characters. */
export function cleanName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const n = name.replace(/[\\/<>\u0000-\u001f]/g, '_').trim().slice(-100);
  return n || 'file';
}
export const storageName = (name: string) => cleanName(name).replace(/[^A-Za-z0-9._-]/g, '_');

export const sizeText = (n?: number) => (!n ? '' : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`);

/** Large photos are shrunk before sending, so they upload quickly on a weak network. Small ones, GIFs and failures are sent as they are. */
export async function shrinkImage(file: File): Promise<File> {
  const mime = mimeOf(file);
  if (mime === 'image/gif' || !isImage(mime) || file.size < 600 * 1024) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale); const h = Math.round(bmp.height * scale);
    const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(bmp, 0, 0, w, h);
    const blob: Blob | null = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.85));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], cleanName(file.name).replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch { return file; }
}
