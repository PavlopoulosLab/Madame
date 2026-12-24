// The settings of a figure as a form in its toolbar: they stay in place while a wide chart scrolls sideways below them.
import { Children, type ReactNode } from 'react';

export default function FigureFields({ children }: { children: ReactNode }) {
  const n = Children.toArray(children).length;
  // one line when there is room: each field is 210 px wide with 18 px between them
  return <div className="fields" style={{ width: n * 228 - 18, maxWidth: '100%', margin: 0 }}>{children}</div>;
}
