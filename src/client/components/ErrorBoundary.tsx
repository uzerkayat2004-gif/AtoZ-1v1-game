import { Component, type ErrorInfo, type ReactNode } from 'react';

type ErrorBoundaryProps = {
  children: ReactNode;
};

type ErrorBoundaryState = {
  hasError: boolean;
  isChunkError: boolean;
};

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = {
    hasError: false,
    isChunkError: false,
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const msg = error?.message ?? '';
    const isChunkError =
      /Loading chunk|dynamically imported module|Failed to fetch dynamically imported/i.test(msg);
    return { hasError: true, isChunkError };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[ErrorBoundary] Uncaught UI error:', error, info.componentStack);
  }

  private handleReload = () => {
    try {
      window.location.reload();
    } catch {
      this.setState({ hasError: false, isChunkError: false });
    }
  };

  private handleRetry = () => {
    this.setState({ hasError: false, isChunkError: false });
  };

  override render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-dvh items-center justify-center bg-bg px-4 py-10 text-ink">
        <div className="card w-full max-w-md rounded-3xl p-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent/15 text-xl font-extrabold text-accent">
            AZ
          </div>
          <h1 className="text-xl font-extrabold tracking-tight text-ink">
            {this.state.isChunkError ? 'Update or Offline Hiccup' : 'Something Hit a Snag'}
          </h1>
          <p className="mt-2 text-sm text-ink-2">
            {this.state.isChunkError
              ? 'This screen could not load — either a new version was just published or your connection dropped.'
              : 'Your stats and progress are safe. Tap reload to jump right back in.'}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={this.handleReload}
              className="btn-primary cursor-pointer rounded-xl px-5 py-2.5 text-sm font-bold"
            >
              Reload App
            </button>
            <button
              type="button"
              onClick={this.handleRetry}
              className="btn-soft cursor-pointer rounded-xl px-4 py-2.5 text-sm font-semibold"
            >
              Try Again
            </button>
          </div>
        </div>
      </div>
    );
  }
}
