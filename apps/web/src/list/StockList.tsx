import { ArrowDownIcon, ArrowUpIcon } from 'lucide-react';
import { memo, type RefObject, useRef } from 'react';
import { Link } from 'wouter';
import { TableCell, TableRow } from '@/components/ui/table.tsx';
import { formatMarketCap, MISSING } from '@/lib/format.ts';
import { probeRender } from '@/lib/renderProbe.ts';
import { cn } from '@/lib/utils.ts';
import type { Stock } from '@/market/protocol/schemas.ts';
import { stocksSuffix, useStockCount } from '@/stocks/stockCount.ts';
import { WatchStar } from '@/watchlist/WatchStar.tsx';
import { Avatar, CELL, ChangeValue, DayCells, PriceValue } from './cells.tsx';
import { ScrollStateContext } from './flash.ts';
import type { Sort, SortKey } from './order.ts';
import { sectorStyle } from './sector.ts';
import { useSubscriptionWindow } from './subscriptionWindow.ts';
import { useIsDesktop } from './useIsDesktop.ts';
import { useElementListVirtualizer, useWindowListVirtualizer } from './useListVirtualizer.ts';

export const TABLE_ROW_HEIGHT = 60;
/** The sticky header is `h-11`. Rows under it are not visible. */
export const TABLE_HEADER_HEIGHT = 44;
export const CARD_HEIGHT = 68;

export interface StockListProps {
  rows: readonly Stock[];
  /** `rows` as symbols, one stable array per change of the list. */
  symbols: readonly string[];
  sort: Sort;
  onSort: (key: SortKey) => void;
  /** Sets the sector filter (the row's sector chip). A stable function. */
  onSector: (sector: string) => void;
  /** The desktop table's scrolling box, for the screen to save and restore its position. */
  scrollerRef?: RefObject<HTMLElement | null>;
}

/** The list: a table from 640 px wide, cards below. Only the rows near the screen exist. */
export function StockList(props: StockListProps) {
  probeRender('StockList');
  // The stock count travels with the link, so the stock's page looks it up in the same list.
  const query = stocksSuffix(useStockCount());
  return useIsDesktop() ? (
    <DesktopTable key="table" {...props} query={query} />
  ) : (
    <PhoneCards key="cards" rows={props.rows} symbols={props.symbols} query={query} />
  );
}

const SURFACE = 'overflow-clip rounded-2xl border border-border bg-card';

/**
 * The stock's link, stretched over its whole row or card with an `::after` box, so a click
 * anywhere on it is a click on the link and the link's name is the symbol and company name.
 */
const ROW_LINK =
  'block min-w-0 outline-none after:absolute after:inset-0 after:content-[""] focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring';

function StockLink({
  stock,
  query,
  children,
}: {
  stock: Stock;
  query: string;
  children: React.ReactNode;
}) {
  return (
    <Link href={`/stocks/${encodeURIComponent(stock.symbol)}${query}`} className={ROW_LINK}>
      {children}
    </Link>
  );
}

// --- desktop ---------------------------------------------------------------

function SortHeader({
  label,
  sortKey,
  sort,
  onSort,
  align = 'left',
  className,
}: {
  label: string;
  sortKey: SortKey;
  sort: Sort;
  onSort: (key: SortKey) => void;
  /** Numbers are right-aligned, like their cells. */
  align?: 'left' | 'right';
  className?: string;
}) {
  const active = sort.key === sortKey;
  const ariaSort = active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : undefined;
  return (
    <th
      scope="col"
      aria-sort={ariaSort}
      className={cn(
        'sticky top-0 z-10 h-11 border-b border-border bg-card px-4 align-middle text-[13px] font-semibold text-muted-foreground',
        align === 'right' ? 'text-right' : 'text-left',
        className,
      )}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={cn(
          '-mx-2 inline-flex h-8 items-center gap-1 rounded-md px-2 hover:bg-muted',
          active && 'text-primary',
        )}
      >
        {label}
        {active ? (
          sort.direction === 'asc' ? (
            <ArrowUpIcon aria-hidden="true" className="size-3.5" />
          ) : (
            <ArrowDownIcon aria-hidden="true" className="size-3.5" />
          )
        ) : null}
      </button>
    </th>
  );
}

const TableStockRow = memo(function TableStockRow({
  stock,
  index,
  query,
  onSector,
}: {
  stock: Stock;
  index: number;
  query: string;
  onSector: (sector: string) => void;
}) {
  probeRender('StockRow', stock.symbol);
  return (
    <TableRow
      aria-rowindex={index + 2}
      className="relative border-0 hover:bg-background"
      style={{ height: TABLE_ROW_HEIGHT }}
    >
      <TableCell className={cn(CELL, 'text-ellipsis whitespace-nowrap')}>
        <StockLink stock={stock} query={query}>
          <span className="flex items-center gap-3">
            <Avatar symbol={stock.symbol} sector={stock.sector} />
            <span className="min-w-0">
              <span className="block truncate text-[15px] leading-5 font-[650]">
                {stock.symbol}
              </span>
              <span className="block truncate text-[13px] leading-[18px] text-muted-foreground">
                {stock.name}
              </span>
            </span>
          </span>
        </StockLink>
      </TableCell>
      <TableCell className={cn(CELL)}>
        <button
          type="button"
          aria-label={`Show only ${stock.sector}`}
          // Out of the tab order: the Sector select does the same, and each row's star stays
          // right after its link (watchlist, "Tab order").
          tabIndex={-1}
          onClick={() => onSector(stock.sector)}
          className="relative z-[1] inline-flex h-6 max-w-full items-center rounded-full px-2.5 text-xs leading-4 font-semibold outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring"
          style={sectorStyle(stock.sector)}
        >
          <span className="truncate">{stock.sector}</span>
        </button>
      </TableCell>
      <TableCell className={cn(CELL, 'text-right text-[15px]')}>
        <PriceValue symbol={stock.symbol} />
      </TableCell>
      <TableCell className={cn(CELL, 'text-right text-[15px]')}>
        <ChangeValue symbol={stock.symbol} kind="change" />
      </TableCell>
      <TableCell className={cn(CELL, 'text-right text-[15px]')}>
        <ChangeValue symbol={stock.symbol} kind="percent" pill />
      </TableCell>
      <DayCells symbol={stock.symbol} />
      <TableCell className={cn(CELL, 'text-right text-sm tabular-nums')}>
        {stock.marketCap === undefined ? MISSING : formatMarketCap(stock.marketCap)}
      </TableCell>
      <TableCell className={cn(CELL, 'px-2 text-center')}>
        <WatchStar symbol={stock.symbol} />
      </TableCell>
    </TableRow>
  );
});

function Spacer({ height }: { height: number }) {
  if (height <= 0) return null;
  return (
    // biome-ignore lint/a11y/noAriaHiddenOnFocusable: a table row is not focusable; a spacer row is only layout, hidden from assistive technology
    <tr aria-hidden="true" style={{ height }}>
      <td colSpan={10} className="p-0" />
    </tr>
  );
}

function DesktopTable({
  rows,
  symbols,
  sort,
  onSort,
  onSector,
  scrollerRef,
  query,
}: StockListProps & { query: string }) {
  const ownRef = useRef<HTMLElement>(null);
  const boxRef = scrollerRef ?? ownRef;
  const { items, paddingTop, paddingBottom, scrollState, visible } = useElementListVirtualizer(
    rows,
    TABLE_ROW_HEIGHT,
    boxRef,
    TABLE_HEADER_HEIGHT,
  );
  useSubscriptionWindow(symbols, visible);

  return (
    <ScrollStateContext.Provider value={scrollState}>
      <section
        ref={boxRef}
        aria-label="Stock list"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the scrolling box must take focus so the keyboard can scroll it
        tabIndex={0}
        data-slot="table-box"
        className="min-h-0 flex-1 overflow-auto rounded-2xl border border-border bg-card focus-visible:outline-offset-[-2px]"
      >
        <table
          aria-label="Stocks"
          aria-rowcount={rows.length + 1}
          className="w-full min-w-[1180px] table-fixed border-separate border-spacing-0 text-sm"
        >
          <colgroup>
            <col style={{ width: '17%' }} />
            <col style={{ width: '12%' }} />
            <col style={{ width: '9%' }} />
            <col style={{ width: '8%' }} />
            <col style={{ width: '9%' }} />
            <col style={{ width: '13%' }} />
            {/* 1D: at least 118 px of the 1,180 px minimum, room for the 84 px line */}
            <col style={{ width: '10%' }} />
            <col style={{ width: '7%' }} />
            {/* Market cap: wide enough for its header on one line */}
            <col style={{ width: '9%' }} />
            <col style={{ width: 56 }} />
          </colgroup>
          <thead>
            <tr aria-rowindex={1}>
              <SortHeader label="Symbol" sortKey="symbol" sort={sort} onSort={onSort} />
              <SortHeader label="Sector" sortKey="sector" sort={sort} onSort={onSort} />
              <SortHeader label="Price" sortKey="price" sort={sort} onSort={onSort} align="right" />
              <SortHeader
                label="Change"
                sortKey="change"
                sort={sort}
                onSort={onSort}
                align="right"
              />
              <SortHeader
                label="Change %"
                sortKey="changePercent"
                sort={sort}
                onSort={onSort}
                align="right"
              />
              <PlainHeader label="Day range" />
              <PlainHeader label="1D" />
              <SortHeader
                label="Volume"
                sortKey="volume"
                sort={sort}
                onSort={onSort}
                align="right"
              />
              <SortHeader
                label="Market cap"
                sortKey="marketCap"
                sort={sort}
                onSort={onSort}
                align="right"
              />
              <th scope="col" className="sticky top-0 z-10 h-11 border-b border-border bg-card p-0">
                <span className="sr-only">Watchlist</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <Spacer height={paddingTop} />
            {items.map((item) => {
              const stock = rows[item.index];
              return stock ? (
                <TableStockRow
                  key={stock.symbol}
                  stock={stock}
                  index={item.index}
                  query={query}
                  onSector={onSector}
                />
              ) : null;
            })}
            <Spacer height={paddingBottom} />
          </tbody>
        </table>
      </section>
    </ScrollStateContext.Provider>
  );
}

function PlainHeader({ label }: { label: string }) {
  return (
    <th
      scope="col"
      className="sticky top-0 z-10 h-11 border-b border-border bg-card px-4 text-left align-middle text-[13px] font-semibold text-muted-foreground"
    >
      {label}
    </th>
  );
}

// --- phone -----------------------------------------------------------------

const CardRow = memo(function CardRow({
  stock,
  index,
  size,
  query,
}: {
  stock: Stock;
  index: number;
  size: number;
  query: string;
}) {
  probeRender('StockRow', stock.symbol);
  return (
    <li
      aria-posinset={index + 1}
      aria-setsize={size}
      className="relative flex items-center gap-3 px-4 shadow-[inset_0_-1px_0_var(--border)] hover:bg-background"
      style={{ height: CARD_HEIGHT }}
    >
      <div className="min-w-0 flex-1">
        <StockLink stock={stock} query={query}>
          <span className="flex items-center gap-3">
            <Avatar symbol={stock.symbol} sector={stock.sector} className="size-10" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] leading-5 font-[650]">
                {stock.symbol}
              </span>
              <span className="block truncate text-[13px] leading-[18px] text-muted-foreground">
                {stock.name}
              </span>
            </span>
          </span>
        </StockLink>
      </div>
      <div className="w-[11ch] shrink-0 text-right tabular-nums" data-slot="card-price">
        <div className="text-[15px] leading-5">
          <PriceValue symbol={stock.symbol} />
        </div>
        <div className="text-[13px] leading-[18px]">
          <ChangeValue symbol={stock.symbol} kind="percent" />
        </div>
      </div>
      <div className="-ml-2 shrink-0">
        <WatchStar symbol={stock.symbol} />
      </div>
    </li>
  );
});

function PhoneCards({
  rows,
  symbols,
  query,
}: Pick<StockListProps, 'rows' | 'symbols'> & { query: string }) {
  const listRef = useRef<HTMLUListElement>(null);
  const { items, paddingTop, paddingBottom, scrollState, visible } = useWindowListVirtualizer(
    rows,
    CARD_HEIGHT,
    listRef,
  );
  useSubscriptionWindow(symbols, visible);

  return (
    <ScrollStateContext.Provider value={scrollState}>
      <div className={SURFACE}>
        <ul
          ref={listRef}
          aria-label="Stocks"
          className="m-0 list-none p-0"
          style={{ paddingTop, paddingBottom }}
        >
          {items.map((item) => {
            const stock = rows[item.index];
            return stock ? (
              <CardRow
                key={stock.symbol}
                stock={stock}
                index={item.index}
                size={rows.length}
                query={query}
              />
            ) : null;
          })}
        </ul>
      </div>
    </ScrollStateContext.Provider>
  );
}
