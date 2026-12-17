import { TriangleAlertIcon, WifiOffIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button.tsx';
import { Skeleton } from '@/components/ui/skeleton.tsx';
import { CHART_HEIGHT } from './chart/size.ts';

/** The chart card: a surface with a border and 16 px of padding. */
export function ChartCard({ children, busy }: { children: ReactNode; busy?: boolean }) {
  return (
    <div
      aria-busy={busy || undefined}
      className="rounded-2xl border border-border bg-card p-4"
      data-testid="chart-card"
    >
      {children}
    </div>
  );
}

/** The chart's place while its history or its code loads: the same size as the chart. */
export function ChartPlaceholder() {
  return (
    <div data-testid="chart-placeholder">
      <div className="h-6" />
      <Skeleton className={`w-full bg-skeleton ${CHART_HEIGHT}`} />
    </div>
  );
}

/** A message in the chart's place, at the chart's height so nothing below it moves. */
export function ChartMessage({
  title,
  children,
  action,
  icon = 'alert',
}: {
  title?: string;
  children: ReactNode;
  action?: { label: string; onClick: () => void; disabled?: boolean };
  icon?: 'alert' | 'offline';
}) {
  const Icon = icon === 'offline' ? WifiOffIcon : TriangleAlertIcon;
  return (
    <ChartCard>
      <div
        className={`flex w-full flex-col items-center justify-center gap-2 text-center ${CHART_HEIGHT}`}
      >
        <Icon aria-hidden="true" className="size-6 text-muted-foreground" />
        {title ? <p className="text-lg leading-[26px] font-bold">{title}</p> : null}
        <p className="max-w-sm text-[15px] leading-[22px] text-muted-foreground">{children}</p>
        {action ? (
          <Button
            type="button"
            onClick={action.onClick}
            disabled={action.disabled}
            className="mt-1 h-10 px-4 text-sm font-semibold"
          >
            {action.label}
          </Button>
        ) : null}
      </div>
    </ChartCard>
  );
}
