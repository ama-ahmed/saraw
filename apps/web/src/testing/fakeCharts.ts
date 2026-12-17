// A stand-in for `lightweight-charts` in component tests (happy-dom has no canvas): it records
// what the app does to the chart and the series.

export interface FakePoint {
  time: number;
  value: number;
}

export class FakeSeries {
  data: FakePoint[] = [];
  setDataCalls: FakePoint[][] = [];
  updates: FakePoint[] = [];

  setData(points: FakePoint[]): void {
    this.data = [...points];
    this.setDataCalls.push([...points]);
  }

  update(point: FakePoint): void {
    this.updates.push(point);
    const last = this.data.at(-1);
    if (last && last.time === point.time) this.data[this.data.length - 1] = point;
    else this.data.push(point);
  }
}

export class FakeChart {
  series: FakeSeries[] = [];
  removed = false;
  crosshair: ((param: unknown) => void) | null = null;
  constructor(
    readonly host: HTMLElement,
    readonly options: Record<string, unknown>,
  ) {}

  addSeries(): FakeSeries {
    const series = new FakeSeries();
    this.series.push(series);
    return series;
  }
  timeScale() {
    return { fitContent: () => {} };
  }
  subscribeCrosshairMove(callback: (param: unknown) => void): void {
    this.crosshair = callback;
  }
  /** What the library does when the pointer rests on a point, or leaves. */
  point(series: FakeSeries, point: FakePoint | null): void {
    this.crosshair?.(
      point
        ? { time: point.time, seriesData: new Map([[series, point]]) }
        : { time: undefined, seriesData: new Map() },
    );
  }
  remove(): void {
    this.removed = true;
  }
}

export const fake = {
  charts: [] as FakeChart[],
  createThrows: false,
  reset(): void {
    fake.charts = [];
    fake.createThrows = false;
  },
  get chart(): FakeChart {
    const chart = fake.charts.at(-1);
    if (!chart) throw new Error('no chart was created');
    return chart;
  },
  get series(): FakeSeries {
    const series = fake.chart.series[0];
    if (!series) throw new Error('no series was added');
    return series;
  },
};

export const fakeLib = {
  createChart(host: HTMLElement, options: Record<string, unknown>): FakeChart {
    if (fake.createThrows) throw new Error('canvas unavailable');
    const chart = new FakeChart(host, options);
    fake.charts.push(chart);
    return chart;
  },
  AreaSeries: { type: 'Area' },
  ColorType: { Solid: 'solid' },
  CrosshairMode: { Normal: 0, Magnet: 1 },
  LineStyle: { Dashed: 2 },
};
