import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ChartMessage } from './ChartStates.tsx';

interface Props {
  children: ReactNode;
  /** Called by "Try again", before the chart is rendered again. */
  onRetry: () => void;
}

interface State {
  failed: boolean;
}

/** Keeps a failure of the chart (its code, or drawing it) inside the chart area. */
export class ChartBoundary extends Component<Props, State> {
  override state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    if (import.meta.env?.DEV) console.error('[chart] failed', error, info.componentStack);
  }

  private retry = (): void => {
    this.props.onRetry();
    this.setState({ failed: false });
  };

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <ChartMessage
        title="Couldn't load the chart"
        action={{ label: 'Try again', onClick: this.retry }}
      >
        Check your connection, then try again.
      </ChartMessage>
    );
  }
}
