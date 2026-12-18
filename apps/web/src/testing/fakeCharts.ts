// A stand-in for `lightweight-charts` in component tests (happy-dom has no canvas): it records
// what the app does to the chart and the series.

export interface FakePoint {
  time: number;
  value: number;
}

export class FakePriceLine {
  constructor(public options: Record<string, unknown>) {}
  applyOptions(options: Record<string, unknown>): void {
    this.options = { ...this.options, ...options };
  }
}

export class FakeSeries {
  data: FakePoint[] = [];
  setDataCalls: FakePoint[][] = [];
  updates: FakePoint[] = [];
  options: Record<string, unknown> = {};
  priceLines: FakePriceLine[] = [];
  markers: { time: number; text?: string; position: string }[] = [];

  applyOptions(options: Record<string, unknown>): void {
    this.options = { ...this.options, ...options };
  }

  createPriceLine(options: Record<string, unknown>): FakePriceLine {
    const line = new FakePriceLine(options);
    this.priceLines.push(line);
    return line;
  }

  priceToCoordinate(price: number): number {
    return 100 - price / 10;
  }

  removePriceLine(line: FakePriceLine): void {
    this.priceLines = this.priceLines.filter((l) => l !== line);
  }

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

  addSeries(_type: unknown, options: Record<string, unknown> = {}): FakeSeries {
    const series = new FakeSeries();
    series.options = { ...options };
    this.series.push(series);
    return series;
  }
  timeScale() {
    return {
      fitContent: () => {},
      timeToCoordinate: (time: number) => time % 1000,
      subscribeSizeChange: () => {},
      subscribeVisibleLogicalRangeChange: () => {},
    };
  }
  priceScale() {
    return { width: () => 60 };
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
  createSeriesMarkers(series: FakeSeries, markers: FakeSeries['markers']) {
    series.markers = [...markers];
    return {
      setMarkers(next: FakeSeries['markers']) {
        series.markers = [...next];
      },
    };
  },
  AreaSeries: { type: 'Area' },
  ColorType: { Solid: 'solid' },
  CrosshairMode: { Normal: 0, Magnet: 1 },
  LineStyle: { Dashed: 2 },
};
