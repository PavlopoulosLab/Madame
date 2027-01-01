import { useEffect, useState } from 'react';
import { announce } from '../lib/announce';

/** Copies a text and says on the button, and to a screen reader, whether it worked. */
export function CopyButton({ text, children = 'Copy', className = 'btn' }: { text: string; children?: string; className?: string }) {
  const [said, say] = useState('');
  useEffect(() => { if (!said) return; const t = window.setTimeout(() => say(''), 1500); return () => clearTimeout(t); }, [said]);
  const tell = (words: string) => { say(words); announce(`${words}.`); };
  return <button type="button" className={className} onClick={() => (navigator.clipboard?.writeText(text) ?? Promise.reject()).then(() => tell('Copied'), () => tell('The browser did not allow copying'))}>{said || children}</button>;
}
