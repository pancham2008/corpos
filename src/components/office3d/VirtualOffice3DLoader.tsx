import React, { Component, lazy, type ErrorInfo, type ReactNode } from 'react';
import { Box, RotateCcw } from 'lucide-react';

async function loadVirtualOffice3DWithRetry(retries = 2, delayMs = 350) {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const mod = await import('../VirtualOffice3D.tsx');
      return { default: mod.VirtualOffice3D };
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, delayMs * (attempt + 1)));
      }
    }
  }
  throw lastError;
}

export const LazyVirtualOffice3D = lazy(() => loadVirtualOffice3DWithRetry(2, 350));

interface VirtualOffice3DBoundaryProps {
  children: ReactNode;
  fullScreen?: boolean;
  onFallbackTo2D: () => void;
}

interface VirtualOffice3DBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class VirtualOffice3DBoundary extends Component<
  VirtualOffice3DBoundaryProps,
  VirtualOffice3DBoundaryState
> {
  state: VirtualOffice3DBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): VirtualOffice3DBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || '3D Virtual Office failed to load.',
    };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Handled cleanly via inline fallback UI without crashing the app shell.
  }

  private handleRetry = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const containerClass = this.props.fullScreen
      ? 'flex h-dvh w-screen flex-col items-center justify-center gap-3 bg-[#060B15] px-6 text-center'
      : 'flex h-[460px] w-full flex-col items-center justify-center gap-3 rounded-xl border border-slate-800 bg-[#070b14] p-6 text-center sm:h-[540px]';

    return (
      <div className={containerClass} role="alert">
        <Box className="h-8 w-8 text-amber-400" />
        <div className="text-sm font-semibold text-slate-100">
          3D Virtual Office could not be initialized
        </div>
        <p className="max-w-md text-xs text-slate-400">
          {this.state.errorMessage}
        </p>
        <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={this.handleRetry}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/50 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/25"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Retry 3D View
          </button>
          <button
            type="button"
            onClick={this.props.onFallbackTo2D}
            className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
          >
            Switch to 2D HQ View
          </button>
        </div>
      </div>
    );
  }
}
