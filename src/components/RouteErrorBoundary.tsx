import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  /** Changing this (the current path) clears the error, so navigating away recovers. */
  resetKey: string;
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/**
 * Keeps one broken screen from blanking the whole app: the header and navigation stay,
 * and the operator can retry or move to another page.
 */
export class RouteErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Screen crashed:', error, info.componentStack);
  }

  componentDidUpdate(prev: Props) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="mx-auto max-w-md space-y-4 py-12 text-center">
        <h2 className="text-lg font-semibold">This screen hit a problem</h2>
        <p className="text-sm text-muted-foreground">
          Nothing you saved is lost. Try again, or use the menu to open another page.
        </p>
        <button
          type="button"
          onClick={() => this.setState({ error: null })}
          className="inline-flex h-11 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          Try again
        </button>
      </div>
    );
  }
}
