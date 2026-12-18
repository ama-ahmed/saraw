import { memo } from 'react';
import { formatChangePercent, formatCount, formatVolume, MISSING } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import { useBreadth, useSummary } from '@/market/market.tsx';
import type { BreadthMessage, SummaryMessage } from '@/market/protocol/schemas.ts';

const HEADING = 'm-0 text-[13px] leading-[18px] font-semibold text-muted-foreground';
const SECTION = 'min-w-0 px-[18px] py-3.5 sm:min-w-[190px] sm:flex-1';

const GAUGE_ARC = 'M4 34 A28 28 0 0 1 60 34';
const GAUGE_LENGTH = 88;

/** A semicircle: advancing in `gain` from the left, declining in `loss` from the right. */
export function Gauge({ breadth }: { breadth: BreadthMessage | null }) {
  const total = breadth?.count ?? 0;
  const up = breadth && total > 0 ? (breadth.advancing / total) * GAUGE_LENGTH : 0;
  const down = breadth && total > 0 ? (breadth.declining / total) * GAUGE_LENGTH : 0;
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="64"
      height="36"
      viewBox="0 0 64 36"
      className="shrink-0"
    >
      <path
        d={GAUGE_ARC}
        fill="none"
        stroke={breadth ? 'var(--line-strong)' : 'var(--border)'}
        strokeWidth="7"
        strokeLinecap="round"
      />
      {up > 0 ? (
        <path
          d={GAUGE_ARC}
          fill="none"
          stroke="var(--gain)"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={`${up} ${GAUGE_LENGTH + 4}`}
        />
      ) : null}
      {down > 0 ? (
        <path
          d="M60 34 A28 28 0 0 0 4 34"
          fill="none"
          stroke="var(--loss)"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={`${down} ${GAUGE_LENGTH + 4}`}
        />
      ) : null}
    </svg>
  );
}

function BreadthSection({ stockCount }: { stockCount: number }) {
  const latest = useBreadth();
  // A breadth counted over another list size (kept while paused) is not this list's.
  const breadth = latest && latest.count === stockCount ? latest : null;
  const share =
    breadth && breadth.count > 0 ? Math.round((breadth.advancing / breadth.count) * 100) : null;
  return (
    <section aria-labelledby="summary-breadth" className={SECTION}>
      <h2 id="summary-breadth" className={HEADING}>
        Breadth
      </h2>
      <div className="mt-1.5 flex items-center gap-3">
        <Gauge breadth={breadth} />
        <div className="min-w-0">
          <p className="m-0 text-[22px] leading-[26px] font-bold tabular-nums">
            {share === null ? MISSING : `${share}%`} up
          </p>
          <p className="m-0 text-[13px] leading-[18px] whitespace-nowrap text-muted-foreground tabular-nums">
            <span className={cn(breadth && 'font-semibold text-gain')}>
              ▲ {breadth ? formatCount(breadth.advancing) : MISSING}
            </span>
            {' · '}
            <span className={cn(breadth && 'font-semibold text-loss')}>
              ▼ {breadth ? formatCount(breadth.declining) : MISSING}
            </span>
            {' · '}
            {breadth ? formatCount(breadth.unchanged) : MISSING} flat
          </p>
        </div>
      </div>
    </section>
  );
}

/** The change % on a tinted round background, as the table's pill. */
export function PercentPill({ value }: { value: number }) {
  const dir = value > 0 ? 'up' : value < 0 ? 'down' : 'flat';
  return (
    <span
      className={cn(
        'inline-flex min-w-[72px] items-center justify-center gap-1 rounded-full px-2.5 py-0.5 text-[13px] leading-5 font-bold tabular-nums',
        dir === 'up' && 'bg-gain-tint text-gain',
        dir === 'down' && 'bg-loss-tint text-loss',
        dir === 'flat' && 'bg-muted text-muted-foreground',
      )}
    >
      {dir !== 'flat' ? (
        <svg
          aria-hidden="true"
          viewBox="0 0 8 8"
          className="size-2 shrink-0"
          fill="currentColor"
          focusable="false"
        >
          {dir === 'up' ? <path d="M4 1 7.5 7h-7z" /> : <path d="M4 7 .5 1h7z" />}
        </svg>
      ) : null}
      {formatChangePercent(value)}
    </span>
  );
}

function MoverRow({
  label,
  mover,
  none,
  loaded,
  nameOf,
}: {
  label: string;
  mover: { symbol: string; changePercent: number } | undefined;
  none: string;
  loaded: boolean;
  nameOf: (symbol: string) => string | undefined;
}) {
  return (
    <div className="flex h-6 items-center gap-2">
      <span className="w-[52px] shrink-0 text-[13px] leading-[18px] text-muted-foreground">
        {label}
      </span>
      {mover ? (
        <>
          <span className="text-sm leading-5 font-bold">{mover.symbol}</span>
          <span className="min-w-0 flex-1 truncate text-[13px] leading-[18px] text-muted-foreground">
            {nameOf(mover.symbol)}
          </span>
          <PercentPill value={mover.changePercent} />
        </>
      ) : (
        <span className="text-[13px] leading-[18px] text-muted-foreground">
          {loaded ? none : MISSING}
        </span>
      )}
    </div>
  );
}

function MoversSection({
  summary,
  nameOf,
}: {
  summary: SummaryMessage | null;
  nameOf: (symbol: string) => string | undefined;
}) {
  return (
    <section aria-labelledby="summary-movers" className={SECTION}>
      <h2 id="summary-movers" className={HEADING}>
        Top movers
      </h2>
      <div className="mt-1.5 flex flex-col gap-0.5">
        <MoverRow
          label="Gainer"
          mover={summary?.gainers[0]}
          none="None up"
          loaded={summary !== null}
          nameOf={nameOf}
        />
        <MoverRow
          label="Loser"
          mover={summary?.losers[0]}
          none="None down"
          loaded={summary !== null}
          nameOf={nameOf}
        />
      </div>
    </section>
  );
}

function ActiveSection({ summary }: { summary: SummaryMessage | null }) {
  const active = summary?.mostActive.slice(0, 3) ?? [];
  const top = active[0]?.volume ?? 0;
  return (
    <section aria-labelledby="summary-active" className={SECTION}>
      <h2 id="summary-active" className={HEADING}>
        Most active
      </h2>
      {active.length === 0 ? (
        <p className="m-0 mt-1.5 text-[13px] leading-[18px] text-muted-foreground">{MISSING}</p>
      ) : (
        <ul className="m-0 mt-1.5 flex list-none flex-col p-0">
          {active.map((item) => (
            <li
              key={item.symbol}
              className="grid h-5 grid-cols-[52px_1fr_56px] items-center gap-2 text-[13px] leading-[18px]"
            >
              <span className="font-bold">{item.symbol}</span>
              <span aria-hidden="true" className="h-1 overflow-hidden rounded-full bg-skeleton">
                <span
                  className="block h-full rounded-full bg-primary"
                  style={{ width: `${top > 0 ? Math.max(2, (item.volume / top) * 100) : 0}%` }}
                />
              </span>
              <span className="text-right tabular-nums">{formatVolume(item.volume)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * The market summary: breadth gauge, top gainer and loser, most active. Reads `breadth` and
 * `summary` itself, so the list never re-renders for them. Keeps its last values while paused.
 */
export const SummaryStrip = memo(function SummaryStrip({
  stockCount,
  nameOf,
}: {
  /** A summary of another list size is not shown. */
  stockCount: number;
  nameOf: (symbol: string) => string | undefined;
}) {
  const latest = useSummary();
  const summary = latest && latest.count === stockCount ? latest : null;
  return (
    <section
      aria-label="Market summary"
      className="flex flex-col divide-y divide-border rounded-2xl border border-border bg-card sm:flex-row sm:divide-x sm:divide-y-0"
    >
      <BreadthSection stockCount={stockCount} />
      <MoversSection summary={summary} nameOf={nameOf} />
      <ActiveSection summary={summary} />
    </section>
  );
});
