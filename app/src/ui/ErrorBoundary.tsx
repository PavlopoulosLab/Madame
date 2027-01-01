// Keeps one failing view from blanking the whole app: shows the error and lets the user go on.
import { Component, type ReactNode } from 'react';

/** A script of the app could not be fetched: the app was updated on the server, or the connection dropped. */
const isLoadFailure = (e: Error) => /dynamically imported module|importing a module script failed|The calculation could not start/i.test(e.message);

export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string; onSave?: () => void; /** true: what broke the page may be gone, so it is drawn once more */ onBroken?: () => boolean }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidUpdate(prev: { resetKey?: string }) { if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null }); }
  componentDidCatch(error: Error) { console.error(error); if (!isLoadFailure(error) && this.props.onBroken?.()) this.setState({ error: null }); }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (isLoadFailure(error)) return (
      <div className="card" role="alert">
        <h2>This page needs a reload</h2>
        <p className="lede">MADAME was updated or the connection dropped, so part of the app could not be loaded. Save your session first, then reload and open the saved file.</p>
        <div className="row">
          {this.props.onSave && <button className="btn" onClick={this.props.onSave}>Save session</button>}
          <button className="btn primary" onClick={() => location.reload()}>Reload page</button>
        </div>
      </div>
    );
    return (
      <div className="card" role="alert">
        <h2>This view could not be shown</h2>
        <p className="lede">{error.message}</p>
        <p className="small muted">The rest of MADAME still works: choose another view, change the settings, or reload the data. If this keeps happening with your data, please report it with the message above.</p>
        <button className="btn small" onClick={() => this.setState({ error: null })}>Try again</button>
      </div>
    );
  }
}
