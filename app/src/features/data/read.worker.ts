// Reads one file off the page (see uploads.ts, which starts a fresh worker per file and ends it afterwards).
import type { Slot } from './FormatPreview';
import { readUpload, type Orientation } from './readUpload';
import { packCounts } from './packCounts';

self.onmessage = async (e: MessageEvent<{ slot: Slot; file: File; orientation: Orientation }>) => {
  const { slot, file, orientation } = e.data;
  const result = await readUpload(slot, file, orientation);
  const { packed, transfer } = packCounts(result);
  (self as unknown as Worker).postMessage(packed, transfer);
};
