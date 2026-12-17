import { TriangleAlertIcon } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from '@/components/ui/button.tsx';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty.tsx';

interface Props {
  children: ReactNode;
  /** Called by "Try again", before the area renders again. */
  onReset?: () => void;
}

interface State {
  error: Error | null;
}

/** Keeps a failure in the list area from taking the page down. */
export class ListBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    if (import.meta.env?.DEV) console.error('[list] render failed', error, info.componentStack);
  }

  private reset = (): void => {
    this.props.onReset?.();
    this.setState({ error: null });
  };

  override render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <Empty className="overflow-clip rounded-2xl border border-border bg-card py-12">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <TriangleAlertIcon aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle className="text-lg leading-[26px] font-bold">
            The list stopped working
          </EmptyTitle>
          <EmptyDescription>
            Something went wrong while showing the stocks. Try again.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button type="button" onClick={this.reset} className="h-10 px-4 text-sm font-semibold">
            Try again
          </Button>
        </EmptyContent>
      </Empty>
    );
  }
}
