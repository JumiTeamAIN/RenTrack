import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { getFriendlyErrorMessage, reportClientDiagnostic } from '../lib/firebase';

interface State {
  hasError: boolean;
  friendlyMessage: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, friendlyMessage: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      friendlyMessage: getFriendlyErrorMessage(
        error,
        'RenTrack encountered an unexpected issue loading this workspace. Please reload the page or sign back in.'
      ),
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('RenTrack UI Error:', error.message, info.componentStack);
    reportClientDiagnostic({
      operationType: 'render',
      path: typeof window !== 'undefined' ? window.location.pathname : null,
      errorMessage: error.message,
      context: info.componentStack?.slice(0, 300),
    });
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-3 text-red-700">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h2 className="text-lg font-semibold text-slate-900">Unable to load workspace</h2>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">
              {this.state.friendlyMessage}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0A192F] text-white text-sm font-medium hover:bg-slate-800 transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              Reload Application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
