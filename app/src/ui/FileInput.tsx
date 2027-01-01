// The only file input of the app: it offers the extensions that its place accepts, and lets the same file be chosen again
// after a correction. What is chosen or dropped is then read with readFile(), which checks the file itself.
import type { InputHTMLAttributes, ReactNode, Ref } from 'react';
import { acceptOf, type FileKind } from '../lib/core/files';

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'accept' | 'onChange'>;

export function FileInput({ kind, onFiles, inputRef, ...rest }: InputProps & { kind: FileKind; onFiles: (files: File[]) => void; inputRef?: Ref<HTMLInputElement> }) {
  return <input ref={inputRef} type="file" accept={acceptOf(kind)} {...rest} onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) onFiles(files); }} />;
}

/** A button that opens the file dialog. `hint`: <FormatPreview place=…>, which shows what the file looks like; no file button goes without. */
export const FileButton = ({ kind, onFiles, multiple, className = 'btn', hint, disabled, children }: { hint: ReactNode; disabled?: boolean; kind: FileKind; onFiles: (files: File[]) => void; multiple?: boolean; className?: string; children: ReactNode }) =>
  <span className="file-btn"><label className={className} aria-disabled={disabled || undefined}>{children}<FileInput kind={kind} multiple={multiple} disabled={disabled} className="sr-only" onFiles={onFiles} /></label>{hint}</span>;

/** What to say when several files were dropped where one belongs: the others are not lost without a word. */
export const onlyFirst = (files: File[]) => `One file belongs here, so only ${files[0].name} was taken. ${files.length === 2 ? `Put ${files[1].name} in its own place.` : 'Put each of the others in its own place.'}`;

/** A file that is dropped beside its box must not replace MADAME, and the open analysis, in the window. */
export function keepDropsOut() {
  const stop = (e: DragEvent) => { if (!e.defaultPrevented && e.dataTransfer?.types.includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'none'; } };
  window.addEventListener('dragover', stop); window.addEventListener('drop', stop);
  return () => { window.removeEventListener('dragover', stop); window.removeEventListener('drop', stop); };
}
