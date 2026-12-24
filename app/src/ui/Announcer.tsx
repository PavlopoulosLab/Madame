import { useSyncExternalStore } from 'react';
import { announcements } from '../lib/announce';

/** The only live region for task results; mounted once by the app shell. */
export const Announcer = () => <div className="sr-only" role="status" aria-live="polite">{useSyncExternalStore(announcements.subscribe, announcements.get)}</div>;
