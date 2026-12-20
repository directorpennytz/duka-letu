import { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let display = error?.message || 'An unexpected application error occurred.';
    try {
      const parsed = JSON.parse(display) as { error?: string; operationType?: string; path?: string };
      if (parsed && typeof parsed.error === 'string') {
        display = `${parsed.error}${parsed.path ? ` (${parsed.operationType ?? 'op'}: ${parsed.path})` : ''}`;
      }
    } catch {
      // plain error string
    }
    return { hasError: true, message: display };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Handled via UI fallback without exposing sensitive internals
  }

  handleReload = (): void => {
    this.setState({ hasError: false, message: '' });
    window.location.reload();
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <div className="max-w-md w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-lg">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0">
              <h1 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Application Error / Hitilafu ya Mfumo
              </h1>
              <p className="text-xs text-slate-600 dark:text-slate-400 break-words">
                {this.state.message}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={this.handleReload}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Reload / Pakia Upya</span>
          </button>
        </div>
      </div>
    );
  }
}
