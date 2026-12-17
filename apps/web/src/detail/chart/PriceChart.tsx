import {
  AreaSeries,
  ColorType,
  CrosshairMode,
  createChart,
  type IChartApi,
  type ISeriesApi,
  LineStyle,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { useEffect, useRef } from 'react';
import { formatPrice } from '@/lib/format.ts';
import { probeRender } from '@/lib/renderProbe.ts';
import { useMarketHandle } from '@/market/market.tsx';
import type { History } from '@/market/protocol/history.ts';
import { type ChartPoint, livePoint, trailingThrottle } from './liveUpdate.ts';
import { CHART_HEIGHT } from './size.ts';
import { timeFormats } from './timeFormat.ts';

/** The live price reaches the chart at most this often. */
export const LIVE_THROTTLE_MS = 250;

// docs/design.md tokens
const ACCENT = '#2251B8';
const LINE = '#E2E7EA';
const INK_MUTED = '#566573';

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
      lineColor: ACCENT,
      lineWidth: 2,
      topColor: 'rgba(34, 81, 184, 0.16)',
      bottomColor: 'rgba(34, 81, 184, 0)',
      priceLineColor: ACCENT,
      crosshairMarkerRadius: 4,
    });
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
    chartRef.current = chart;
    seriesRef.current = series;
    return () => {
      chartRef.current = null;
      seriesRef.current = null;
      chart.remove();
    };
  }, []);

  // The history: drawn again when the points change (range switch, refetch). It starts from the
  // latest live price, and follows it from then on.
  useEffect(() => {
    const chart = chartRef.current;
    const series = seriesRef.current;
    if (!chart || !series) return;
    const data = history.points.map((p) => ({
      time: (p.ts / 1000) as UTCTimestamp,
      value: p.price,
    }));
    series.setData(data);
    chart.timeScale().fitContent();
    lastRef.current = data.at(-1);

    const apply = () => {
      const quote = store.get(symbol);
      if (!quote) return;
      const point = livePoint(lastRef.current, history.intervalMs, quote);
      if (!point) return;
      series.update({ time: point.time as UTCTimestamp, value: point.value });
      lastRef.current = point;
    };
    apply();
    const throttle = trailingThrottle(apply, LIVE_THROTTLE_MS);
    const unsubscribe = store.subscribe(symbol, throttle.call);
    return () => {
      unsubscribe();
      throttle.cancel();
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
      <div ref={hostRef} aria-hidden="true" className={`w-full ${CHART_HEIGHT}`} />
    </>
  );
}
