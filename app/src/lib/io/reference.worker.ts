// Turns a downloaded file into a library away from the page, which stays responsive (see referenceLibraries.ts).
import { buildBugSigDB, buildTraits } from './referenceRules';

const reply = (message: unknown) => (self as unknown as Worker).postMessage(message);
self.onmessage = (e: MessageEvent<{ id: 'bugsigdb' | 'traits'; bytes: Uint8Array }>) => {
  try { reply({ lib: (e.data.id === 'bugsigdb' ? buildBugSigDB : buildTraits)(new TextDecoder().decode(e.data.bytes)) }); }
  catch (err) { reply({ error: (err as Error).message }); }
};
