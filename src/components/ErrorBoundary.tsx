import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || 'An unexpected error occurred.' };
  }

  componentDidCatch(error: Error) {
    console.error('Application ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen liquid-canvas flex items-center justify-center p-6">
          <div className="liquid-glass-strong max-w-lg w-full rounded-3xl p-8 text-center">
            <h1 className="text-2xl font-display font-semibold text-slate-900 dark:text-slate-100">
              Something interrupted the workspace
            </h1>
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-300 break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 liquid-btn-primary px-5 py-2.5 rounded-2xl text-sm font-medium"
            >
              Reload Workspace
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
