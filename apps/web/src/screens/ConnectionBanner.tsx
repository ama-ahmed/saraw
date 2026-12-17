import type { ReactNode } from 'react';
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert.tsx';
import { Button } from '@/components/ui/button.tsx';
import { cn } from '@/lib/utils.ts';
import { useConnectionState, useOfflineReason } from '@/market/market.tsx';

function Banner({
  tone,
  title,
  children,
  action,
}: {
  tone: 'warn' | 'neutral';
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    // The connection chip is the one live region; banners are plain notes.
    <Alert
      role="note"
      className={cn(
        'mt-4 items-center gap-y-1 py-3 text-[15px]',
        tone === 'warn' ? 'border-warn/30 bg-warn-tint text-warn' : 'bg-muted text-foreground',
        action && 'sm:pr-28',
      )}
    >
      <AlertTitle className="font-semibold">{title}</AlertTitle>
      <AlertDescription className={tone === 'warn' ? 'text-warn' : undefined}>
        {children}
      </AlertDescription>
      {action ? <AlertAction className="top-1/2 -translate-y-1/2">{action}</AlertAction> : null}
    </Alert>
  );
}

/** Says why prices are not live, and what happens next. Rows keep their last prices. */
export function ConnectionBanner() {
  const state = useConnectionState();
  const reason = useOfflineReason();

  if (state === 'reconnecting') {
    return (
      <Banner tone="warn" title="Reconnecting to live prices.">
        You're seeing the last prices received.
      </Banner>
    );
  }
  if (state === 'offline' && reason === 'version-refused') {
    return (
      <Banner
        tone="neutral"
        title="This page is out of date."
        action={
          <Button type="button" size="sm" onClick={() => window.location.reload()}>
            Reload
          </Button>
        }
      >
        Reload it to keep getting prices.
      </Banner>
    );
  }
  if (state === 'offline' && reason === 'browser-offline') {
    return (
      <Banner tone="neutral" title="You're offline.">
        Prices will update when your connection is back.
      </Banner>
    );
  }
  return null;
}
