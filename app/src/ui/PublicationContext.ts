import { createContext } from 'react';
import type { Ctx } from '../app/context';

// Capture the current workspace at export time, even if subsequent filters change.
export const PublicationContext = createContext<Ctx | null>(null);
