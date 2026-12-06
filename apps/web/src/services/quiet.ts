// While this device is recording or broadcasting, the app keeps its own sounds quiet
// (class ring, message chime) so they do not leak into the recording.
// A web page cannot silence phone calls or other apps; turn on Do Not Disturb for that.
let depth = 0;
export const enterQuiet = (): void => { depth += 1; };
export const leaveQuiet = (): void => { depth = Math.max(0, depth - 1); };
export const isQuiet = (): boolean => depth > 0;
