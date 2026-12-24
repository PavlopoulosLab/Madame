// Short messages for screen readers. One permanent live region (ui/Announcer) shows the latest message, so a progress
// bar does not have to be a live region itself.
let text = '';
const listeners = new Set<() => void>();
export function announce(message: string) {
  text = message === text ? message + '\u00a0' : message; // a repeated message is announced again
  listeners.forEach((l) => l());
}
export const announcements = {
  get: () => text,
  subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
};
