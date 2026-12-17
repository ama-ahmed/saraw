import { lazy } from 'react';

/** The only place that names the chart's file, so the build splits it into its own chunk. */
const importChart = () => import('./PriceChart.tsx');

/** Imports of the chart's code that failed in a row, for the component that shows it. */
let importFailures = 0;
const countedImport = () =>
  importChart().then(
    (module) => {
      importFailures = 0;
      return module;
    },
    (error: unknown) => {
      importFailures++;
      throw error;
    },
  );

let Chart = lazy(countedImport);

/** True when loading the chart's code has failed twice in a row: only a new page load helps. */
export function importKeepsFailing(): boolean {
  return importFailures >= 2;
}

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
  Chart = lazy(countedImport);
  return Chart;
}
