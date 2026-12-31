// The only file input of the app: it offers the extensions that its place accepts, and lets the same file be chosen again
// after a correction. What is chosen or dropped is then read with readFile(), which checks the file itself.
import type { InputHTMLAttributes, ReactNode, Ref } from 'react';
import { acceptOf, type FileKind } from '../lib/core/files';

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'accept' | 'onChange'>;

export function FileInput({ kind, onFiles, inputRef, ...rest }: InputProps & { kind: FileKind; onFiles: (files: File[]) => void; inputRef?: Ref<HTMLInputElement> }) {
  return <input ref={inputRef} type="file" accept={acceptOf(kind)} {...rest} onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) onFiles(files); }} />;
}

/** a button that opens the file dialog */
export const FileButton = ({ kind, onFiles, multiple, className = 'btn', children }: { kind: FileKind; onFiles: (files: File[]) => void; multiple?: boolean; className?: string; children: ReactNode }) =>
  <label className={className}>{children}<FileInput kind={kind} multiple={multiple} className="sr-only" onFiles={onFiles} /></label>;
