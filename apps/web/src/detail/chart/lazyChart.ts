import { lazy } from 'react';

/** The only place that names the chart's file, so the build splits it into its own chunk. */
const importChart = () => import('./PriceChart.tsx');

let Chart = lazy(importChart);

/** The chart component of this page load. */
export function currentChart() {
  return Chart;
}

/** Starts the download without waiting for the chart to be drawn. Failures show later. */
export function preloadChart(): void {
  importChart().catch(() => {});
}

/** A failed `lazy` stays failed, so "Try again" needs a new one. */
export function renewChart() {
  Chart = lazy(importChart);
  return Chart;
}
