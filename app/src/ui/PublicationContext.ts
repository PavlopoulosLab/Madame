import { createContext } from 'react';
import type { Settings } from '../lib/core/types';

/** What a figure needs from the workspace when it is exported: read at that moment, so both always match the settings the
 * figure was drawn with. Null outside the workspace (home page). */
export interface Publication { methods: (figure: string) => Promise<string>; settings: () => Settings }
export const PublicationContext = createContext<Publication | null>(null);
