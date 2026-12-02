import { Component, type ReactNode } from "react";

interface Props {
  children: ReactNode;
  /** Undo the last change to this tab, if that makes sense for it. */
  onUndo?: () => void;
  onClose?: () => void;
}
interface State {
  error: Error | null;
}

/**
 * Keeps a crash inside one tab from blanking the whole app. Work is already
 * autosaved, so the fallback offers ways back: retry, undo the edit that
 * triggered the crash, or close the tab.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    console.error("Automata Studio caught an error:", error, info.componentStack);
  }

  private reset = () => this.setState({ error: null });

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="crash" role="alert">
        <h2>Something went wrong in this tab</h2>
        <p>The rest of the app is fine, and your other tabs are saved. You can try again, undo the last change, or close this tab.</p>
        <pre className="mono small">{error.message || String(error)}</pre>
        <div className="button-row">
          <button className="primary" onClick={this.reset}>
            Try again
          </button>
          {this.props.onUndo && (
            <button
              onClick={() => {
                this.props.onUndo!();
                this.reset();
              }}
            >
              Undo last change
            </button>
          )}
          {this.props.onClose && <button onClick={this.props.onClose}>Close this tab</button>}
        </div>
        <p className="muted small">
          If it keeps happening, please open an issue on GitHub with the message above and the machine (Save .jff) that caused it.
        </p>
      </div>
    );
  }
}
