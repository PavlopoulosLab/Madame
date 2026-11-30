// Keeps one failing view from blanking the whole app: shows the error and lets the user go on.
import { Component, type ReactNode } from 'react';

export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidUpdate(prev: { resetKey?: string }) { if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null }); }
  componentDidCatch(error: Error) { console.error(error); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="card">
        <h2>This view could not be shown</h2>
        <p className="lede">{this.state.error.message}</p>
        <p className="small muted">The rest of MADAME still works: choose another view, change the settings, or reload the data. If this keeps happening with your data, please report it with the message above.</p>
        <button className="btn small" onClick={() => this.setState({ error: null })}>Try again</button>
      </div>
    );
  }
}
