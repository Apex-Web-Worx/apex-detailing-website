import { Component, type ErrorInfo, type ReactNode } from "react";

type Props = { children: ReactNode };
type State = { error: Error | null };

/**
 * Catch render crashes so mobile never sticks on a blank white root.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("hawerz ErrorBoundary", error, info.componentStack);
  }

  private reset = () => {
    this.setState({ error: null });
  };

  render() {
    if (!this.state.error) return this.props.children;

    return (
      <div className="safe-pad mx-auto flex min-h-[100dvh] max-w-lg flex-col justify-center gap-4 px-4 py-10 text-[var(--ink)]">
        <p className="font-display text-2xl tracking-tight">Something went wrong</p>
        <p className="text-sm text-[var(--muted)]">
          hawerz hit an error on this screen. Your hours are still saved — try
          again or reload.
        </p>
        <p className="rounded-xl border border-[var(--line)] bg-[var(--bg-1)] p-3 font-mono text-[11px] text-[var(--muted)]">
          {this.state.error.message || "Unknown error"}
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            className="tap min-h-12 flex-1 rounded-xl bg-[var(--day)] text-sm font-bold text-[#041018]"
            onClick={this.reset}
          >
            Try again
          </button>
          <button
            type="button"
            className="tap min-h-12 flex-1 rounded-xl border border-[var(--line)] text-sm font-semibold"
            onClick={() => window.location.reload()}
          >
            Reload app
          </button>
        </div>
      </div>
    );
  }
}
