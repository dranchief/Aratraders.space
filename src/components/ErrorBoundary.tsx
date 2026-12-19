import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || 'Unexpected application error.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('ARATRADERS UI ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#09090b] text-white flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl bg-[#111114] border border-zinc-800 p-6 space-y-4">
            <h1 className="text-lg font-bold">Something went wrong</h1>
            <p className="text-sm text-zinc-400 break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="h-10 px-5 rounded-xl bg-[#fe2c55] hover:bg-[#e8264d] text-white text-sm font-semibold"
            >
              Reload ARATRADERS
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
