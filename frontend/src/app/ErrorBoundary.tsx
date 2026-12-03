import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ErrorState } from '@ops/ui';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public override state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message };
  }

  public override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Unhandled UI error:', error, info);
  }

  public override render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div style={{ padding: 'var(--space-8)' }}>
          <ErrorState
            title="Application rendering error"
            description={this.state.message || 'An unexpected UI error occurred.'}
            actionLabel="Reload view"
            onAction={() => this.setState({ hasError: false, message: '' })}
          />
        </div>
      );
    }

    return this.props.children;
  }
}
