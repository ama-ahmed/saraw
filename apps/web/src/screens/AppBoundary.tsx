import { Component, type ErrorInfo, type ReactNode } from 'react';
import { useLocation } from 'wouter';
import { Button } from '@/components/ui/button.tsx';
import { GoToMarkets } from '@/routing/GoToMarkets.tsx';
import { ScreenHeading } from '@/routing/screen.tsx';
import { pageTitle } from '@/routing/titles.ts';

function Fallback() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-[1120px] flex-col items-start gap-3 px-4 py-12 sm:px-8">
      <title>{pageTitle('Something went wrong')}</title>
      <ScreenHeading className="text-[26px] leading-8 font-bold tracking-[-0.02em] outline-none sm:text-[32px] sm:leading-[38px]">
        Something went wrong
      </ScreenHeading>
      <p className="text-[15px] leading-[22px] text-muted-foreground">
        This screen couldn't be shown. Reload the page, or go back to Markets.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          onClick={() => window.location.reload()}
          className="h-10 px-4 text-sm font-semibold"
        >
          Reload page
        </Button>
        <GoToMarkets />
      </div>
    </main>
  );
}

interface Props {
  children: ReactNode;
  /** When this changes, a shown error is cleared and the screen is tried again. */
  location: string;
}

interface State {
  failed: boolean;
  /** The address the state was last derived for. */
  location: string;
}

class Boundary extends Component<Props, State> {
  override state: State = { failed: false, location: this.props.location };

  /** A new address clears a shown error before rendering, so the next screen is tried once. */
  static getDerivedStateFromProps(props: Props, state: State): State | null {
    if (props.location === state.location) return null;
    return { failed: false, location: props.location };
  }

  static getDerivedStateFromError(): Pick<State, 'failed'> {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[app] a screen failed to render', error, info.componentStack);
  }

  override render(): ReactNode {
    return this.state.failed ? <Fallback /> : this.props.children;
  }
}

/** The last resort: a screen that fails to render shows this instead of a blank page. */
export function AppBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <Boundary location={location}>{children}</Boundary>;
}
