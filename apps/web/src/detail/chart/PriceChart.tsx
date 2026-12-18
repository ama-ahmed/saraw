import {
  AreaSeries,
  ColorType,
  CrosshairMode,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  LineStyle,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { useEffect, useRef } from 'react';
import { type Direction, direction, formatPrice } from '@/lib/format.ts';
import { probeRender } from '@/lib/renderProbe.ts';
import { useMarketHandle } from '@/market/market.tsx';
import type { History } from '@/market/protocol/history.ts';
import { type ChartPoint, livePoint, trailingThrottle } from './liveUpdate.ts';
import { CHART_HEIGHT } from './size.ts';
import { timeFormats } from './timeFormat.ts';

/** The live price reaches the chart at most this often. */
export const LIVE_THROTTLE_MS = 250;

// docs/design.md tokens
const LINE = '#E2E7EA';
const INK = '#132330';
const INK_MUTED = '#566573';

/** The line and area take the colour of the range's change (decision in docs/design.md). */
const COLOURS: Record<Direction, { line: string; rgb: string }> = {
  up: { line: '#0B7A4B', rgb: '11, 122, 75' },
  down: { line: '#C23A2E', rgb: '194, 58, 46' },
  flat: { line: INK_MUTED, rgb: '86, 101, 115' },
};

/** A label over the chart (high, low, previous close): placed by `placeRef`, hidden when empty. */
const MARK_LABEL =
  'pointer-events-none invisible absolute z-10 -translate-x-1/2 rounded bg-card/90 px-1 text-[11px] leading-4 font-semibold whitespace-nowrap text-muted-foreground tabular-nums empty:hidden';

function setLabel(label: HTMLSpanElement | null, text: string) {
  if (label) label.textContent = text;
}

function seriesColours(dir: Direction) {
  const { line, rgb } = COLOURS[dir];
  return {
    lineColor: line,
    topColor: `rgba(${rgb}, 0.16)`,
    bottomColor: `rgba(${rgb}, 0)`,
    priceLineColor: line,
  };
}

export interface PriceChartProps {
  symbol: string;
  history: History;
  /** An IANA time zone for the labels. The browser's own when not given. */
  timeZone?: string;
}

/**
 * The price chart, the only module that imports `lightweight-charts` (it loads on demand).
 * It is fed from outside React: history through `setData`, live prices through `update`,
 * the crosshair label through `textContent`. A tick never renders this component.
 */
export default function PriceChart({ symbol, history, timeZone }: PriceChartProps) {
  probeRender('PriceChart', symbol);
  const { store } = useMarketHandle();
  const hostRef = useRef<HTMLDivElement>(null);
  const priceRef = useRef<HTMLSpanElement>(null);
  const dateRef = useRef<HTMLSpanElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Area'> | null>(null);
  const markersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const highRef = useRef<HTMLSpanElement>(null);
  const lowRef = useRef<HTMLSpanElement>(null);
  const closeRef = useRef<HTMLSpanElement>(null);
  /** Puts the labels over the chart again: after a draw, a resize or a new high or low. */
  const placeRef = useRef<() => void>(() => {});
  const lastRef = useRef<ChartPoint | undefined>(undefined);
  const formatsRef = useRef(timeFormats(history.range, timeZone));
  formatsRef.current = timeFormats(history.range, timeZone);

  // The chart itself: created once per mount, removed on unmount.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const chart = createChart(host, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: INK_MUTED,
        fontSize: 12,
        fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
        attributionLogo: false,
      },
      grid: { vertLines: { visible: false }, horzLines: { color: LINE } },
      rightPriceScale: { borderVisible: false },
      timeScale: {
        borderVisible: false,
        timeVisible: true,
        fixLeftEdge: true,
        fixRightEdge: true,
        tickMarkFormatter: (time: Time) => formatsRef.current.axis(Number(time)),
      },
      localization: { priceFormatter: (price: number) => formatPrice(price) },
      crosshair: {
        mode: CrosshairMode.Magnet,
        vertLine: { style: LineStyle.Dashed, color: INK_MUTED, labelVisible: false },
        horzLine: { style: LineStyle.Dashed, color: INK_MUTED, labelVisible: false },
      },
      handleScroll: false,
      handleScale: false,
    });
    const series = chart.addSeries(AreaSeries, {
      ...seriesColours('flat'),
      lineWidth: 2,
      crosshairMarkerRadius: 4,
    });
    markersRef.current = createSeriesMarkers(series, []);
    chart.subscribeCrosshairMove((param) => {
      const price = priceRef.current;
      const date = dateRef.current;
      if (!price || !date) return;
      const data = param.time === undefined ? undefined : param.seriesData.get(series);
      const raw = (data as { value?: unknown } | undefined)?.value;
      const value = typeof raw === 'number' ? raw : undefined;
      if (param.time === undefined || value === undefined) {
        price.textContent = '';
        date.textContent = '';
        return;
      }
      price.textContent = formatPrice(value);
      date.textContent = formatsRef.current.point(Number(param.time));
    });
    // The labels are HTML over the canvas, so they can be kept inside the chart's edges.
    chart.timeScale().subscribeSizeChange(() => placeRef.current());
    chart.timeScale().subscribeVisibleLogicalRangeChange(() => placeRef.current());
    // The time scale reports width changes only; the price scale moves with the height too.
    const resize =
      typeof ResizeObserver === 'function' ? new ResizeObserver(() => placeRef.current()) : null;
    resize?.observe(host);
    chartRef.current = chart;
    seriesRef.current = series;
    return () => {
      resize?.disconnect();
      chartRef.current = null;
      seriesRef.current = null;
      markersRef.current = null;
      chart.remove();
    };
  }, []);

  // The history: drawn again when the points change (range switch, refetch). It starts from the
  // latest live price, and follows it from then on: the last point, the colour of the range's
  // change, the high and low marks and, on 1D, the previous close line.
  useEffect(() => {
    const chart = chartRef.current;
    const series = seriesRef.current;
    const markers = markersRef.current;
    const host = hostRef.current;
    if (!chart || !series || !markers || !host) return;
    const data = history.points.map((p) => ({
      time: (p.ts / 1000) as UTCTimestamp,
      value: p.price,
    }));
    series.setData(data);
    chart.timeScale().fitContent();
    lastRef.current = data.at(-1);
    const first = data[0]?.value;

    let high: ChartPoint | undefined;
    let low: ChartPoint | undefined;
    for (const point of data) {
      if (!high || point.value > high.value) high = point;
      if (!low || point.value < low.value) low = point;
    }
    const drawMarks = () => {
      if (!high || !low) {
        markers.setMarkers([]);
        delete host.dataset.high;
        delete host.dataset.low;
        setLabel(highRef.current, '');
        setLabel(lowRef.current, '');
        return;
      }
      const marks = [
        {
          time: high.time as UTCTimestamp,
          position: 'aboveBar' as const,
          shape: 'circle' as const,
          size: 0.5,
          color: INK,
        },
        {
          time: low.time as UTCTimestamp,
          position: 'belowBar' as const,
          shape: 'circle' as const,
          size: 0.5,
          color: INK,
        },
      ].sort((a, b) => a.time - b.time);
      markers.setMarkers(marks);
      host.dataset.high = high.value.toFixed(2);
      host.dataset.low = low.value.toFixed(2);
      setLabel(highRef.current, `High ${formatPrice(high.value)}`);
      setLabel(lowRef.current, `Low ${formatPrice(low.value)}`);
      placeRef.current();
    };

    let dir: Direction | undefined;
    const colour = (price: number | undefined) => {
      const next = first === undefined || price === undefined ? 'flat' : direction(price - first);
      if (next === dir) return;
      dir = next;
      series.applyOptions(seriesColours(next));
      host.dataset.trend = next;
    };
    colour(lastRef.current?.value);

    let closeLine: IPriceLine | null = null;
    let close: number | undefined;
    placeRef.current = () => {
      const width = host.clientWidth - chart.priceScale('right').width();
      const at = (label: HTMLSpanElement | null, time: number, price: number, above: boolean) => {
        if (!label) return;
        const x = chart.timeScale().timeToCoordinate(time as UTCTimestamp);
        const y = series.priceToCoordinate(price);
        if (x === null || y === null) {
          label.style.visibility = 'hidden';
          return;
        }
        const half = label.offsetWidth / 2;
        const left = Math.min(Math.max(x, half + 2), Math.max(half + 2, width - half - 2));
        label.style.visibility = 'visible';
        label.style.left = `${left}px`;
        label.style.top = `${above ? y - 26 : y + 8}px`;
      };
      if (high) at(highRef.current, high.time, high.value, true);
      if (low) at(lowRef.current, low.time, low.value, false);
      const label = closeRef.current;
      if (label) {
        const y = close === undefined ? null : series.priceToCoordinate(close);
        label.style.visibility = y === null ? 'hidden' : 'visible';
        if (y !== null) label.style.top = `${y - 20}px`;
      }
    };
    drawMarks();
    const previousClose = (price: number, change: number) => {
      if (history.range !== '1D') return;
      const next = price - change;
      if (!Number.isFinite(next) || next === close) return;
      close = next;
      if (closeLine) closeLine.applyOptions({ price: close });
      else
        closeLine = series.createPriceLine({
          price: close,
          color: INK_MUTED,
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: false,
          title: '',
        });
      host.dataset.previousClose = close.toFixed(2);
      setLabel(closeRef.current, `Previous close ${formatPrice(close)}`);
      placeRef.current();
    };

    const apply = () => {
      const quote = store.get(symbol);
      if (!quote) return;
      previousClose(quote.price, quote.change);
      const point = livePoint(lastRef.current, history.intervalMs, quote);
      if (!point) return;
      series.update({ time: point.time as UTCTimestamp, value: point.value });
      lastRef.current = point;
      colour(point.value);
      // The marks move only when the live price makes a new high or low, not on every tick.
      let moved = false;
      if (high && point.value > high.value) {
        high = point;
        moved = true;
      }
      if (low && point.value < low.value) {
        low = point;
        moved = true;
      }
      if (moved) drawMarks();
      // The price scale can rescale with the new point: the labels follow (a few style writes).
      else placeRef.current();
    };
    apply();
    // After the chart has drawn the new data at its final size.
    const frame = requestAnimationFrame(() => placeRef.current());
    const throttle = trailingThrottle(apply, LIVE_THROTTLE_MS);
    const unsubscribe = store.subscribe(symbol, throttle.call);
    return () => {
      unsubscribe();
      throttle.cancel();
      cancelAnimationFrame(frame);
      if (closeLine) series.removePriceLine(closeLine);
      delete host.dataset.previousClose;
      setLabel(closeRef.current, '');
      placeRef.current = () => {};
    };
  }, [history, symbol, store]);

  return (
    <>
      <div className="flex h-6 items-baseline gap-3 max-sm:justify-start sm:justify-end">
        <span
          ref={priceRef}
          className="text-[15px] leading-5 font-[650] tabular-nums"
          data-testid="crosshair-price"
        />
        <span
          ref={dateRef}
          className="text-[13px] leading-[18px] text-muted-foreground"
          data-testid="crosshair-date"
        />
      </div>
      <div className="relative">
        <div ref={hostRef} aria-hidden="true" className={`w-full ${CHART_HEIGHT}`} />
        <span ref={highRef} aria-hidden="true" className={MARK_LABEL} data-testid="chart-high" />
        <span ref={lowRef} aria-hidden="true" className={MARK_LABEL} data-testid="chart-low" />
        <span
          ref={closeRef}
          aria-hidden="true"
          className={`${MARK_LABEL} left-1 translate-x-0`}
          data-testid="chart-previous-close"
        />
      </div>
    </>
  );
}
