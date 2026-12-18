// Market cap and average daily volume of the real stocks: approximate, simulated figures for a
// realistic look only (rounded from late-2024 values). Nothing here is market data.
// Each entry: [market cap in billions of US dollars, average daily volume in millions of shares].
const REAL_FIGURES: Record<string, readonly [capBillions: number, volumeMillions: number]> = {
  AAPL: [3480, 52],
  MSFT: [3100, 21],
  NVDA: [3300, 240],
  AVGO: [800, 25],
  ORCL: [480, 9],
  CRM: [320, 6],
  ADBE: [210, 3],
  AMD: [225, 40],
  INTC: [95, 50],
  CSCO: [235, 20],
  QCOM: [185, 8],
  TXN: [180, 6],
  IBM: [205, 4],
  NOW: [205, 1.5],
  INTU: [175, 1.5],
  AMAT: [140, 6],
  MU: [110, 20],
  LRCX: [100, 10],
  KLAC: [90, 1],
  PANW: [125, 6],
  SNPS: [80, 1],
  CDNS: [80, 1.5],
  ADSK: [62, 1.5],
  WDAY: [65, 2.5],
  ANET: [120, 7],
  FTNT: [75, 5],
  CRWD: [85, 3.5],
  PLTR: [140, 50],
  DELL: [85, 7],
  HPQ: [33, 7],
  GOOGL: [2100, 28],
  META: [1500, 12],
  NFLX: [320, 3.5],
  DIS: [175, 9],
  CMCSA: [150, 20],
  T: [160, 35],
  VZ: [170, 20],
  TMUS: [260, 4],
  CHTR: [55, 0.9],
  EA: [38, 2.5],
  AMZN: [2200, 40],
  TSLA: [800, 90],
  HD: [390, 3],
  MCD: [212, 3.2],
  NKE: [120, 9],
  SBUX: [105, 8],
  LOW: [140, 3],
  BKNG: [150, 0.3],
  TJX: [135, 5],
  ABNB: [80, 4.5],
  GM: [50, 14],
  F: [43, 60],
  MAR: [75, 1.5],
  CMG: [75, 25],
  ORLY: [63, 0.3],
  ROST: [50, 2.5],
  YUM: [38, 2],
  DHI: [50, 2.5],
  LULU: [40, 2],
  EBAY: [32, 5],
  WMT: [780, 17],
  PG: [400, 7],
  KO: [270, 14],
  PEP: [205, 6],
  COST: [400, 2],
  PM: [195, 5],
  MDLZ: [85, 6],
  CL: [75, 4],
  MO: [90, 8],
  KMB: [45, 3],
  GIS: [35, 4],
  KHC: [38, 9],
  JPM: [675, 9.1],
  BAC: [330, 38],
  WFC: [215, 17],
  GS: [175, 2.5],
  MS: [195, 7],
  C: [120, 15],
  BLK: [150, 0.8],
  SCHW: [130, 7],
  AXP: [210, 3],
  V: [590, 6.5],
  MA: [480, 2.5],
  PYPL: [80, 10],
  SPGI: [150, 1.2],
  USB: [70, 8],
  PNC: [80, 2.3],
  CB: [110, 1.8],
  MMC: [105, 1.8],
  AON: [80, 1.2],
  COF: [70, 3],
  'BRK.B': [1010, 3.8],
  LLY: [850, 3.5],
  UNH: [520, 3.5],
  JNJ: [380, 7],
  ABBV: [320, 6],
  MRK: [250, 9],
  PFE: [160, 35],
  TMO: [215, 1.5],
  ABT: [195, 6],
  DHR: [175, 3],
  AMGN: [150, 2.5],
  ISRG: [190, 1.8],
  BMY: [110, 12],
  GILD: [115, 7],
  CVS: [70, 10],
  MDT: [110, 5.5],
  SYK: [140, 1.3],
  VRTX: [115, 1.3],
  REGN: [95, 0.9],
  ZTS: [80, 2.5],
  BSX: [140, 6],
  CAT: [185, 2.7],
  GE: [200, 5.5],
  HON: [140, 3.5],
  UPS: [110, 4.5],
  BA: [100, 9.5],
  RTX: [160, 5.5],
  LMT: [130, 1.2],
  DE: [115, 1.5],
  UNP: [140, 2.7],
  MMM: [70, 3.5],
  ETN: [140, 2.5],
  EMR: [62, 3],
  FDX: [70, 2],
  NOC: [75, 0.9],
  UBER: [145, 22],
  XOM: [480, 15.6],
  CVX: [290, 7.5],
  COP: [130, 7],
  SLB: [62, 11],
  EOG: [72, 3.5],
  OXY: [48, 10],
  PSX: [55, 3],
  MPC: [52, 3],
  NEE: [150, 9],
  DUK: [85, 3.5],
  SO: [95, 4.5],
  D: [48, 5],
  AEP: [52, 3],
  EXC: [40, 7],
  PLD: [115, 3.5],
  AMT: [100, 2.5],
  EQIX: [85, 0.5],
  O: [50, 5],
  SPG: [55, 1.8],
  LIN: [215, 2],
  SHW: [90, 1.5],
  FCX: [65, 14],
  NEM: [55, 9],
  ECL: [70, 1.2],
};

export interface Figures {
  /** Market capitalisation in US dollars, a whole number above 0. Simulated. */
  marketCap: number;
  /** Average daily volume in shares, a whole number above 0. Simulated. */
  averageVolume: number;
}

/** Figures of a real stock, or undefined for a symbol that is not one of them. */
export function realFigures(symbol: string): Figures | undefined {
  const f = REAL_FIGURES[symbol];
  if (!f) return undefined;
  return { marketCap: Math.round(f[0] * 1e9), averageVolume: Math.round(f[1] * 1e6) };
}

/** Documented range of the generated stocks' market caps, in US dollars (clamped). */
export const GENERATED_CAP_MIN = 500_000_000;
export const GENERATED_CAP_MAX = 50_000_000_000;

/**
 * Figures of a generated stock from three uniform numbers in [0, 1): market cap log-normal
 * around 3 billion dollars, clamped to 0.5 to 50 billion (rounded to 10 million); average
 * volume is 0.2 % to 1.2 % of its shares (market cap / reference price) a day, at least 10,000.
 */
export function generatedFigures(
  u1: number,
  u2: number,
  u3: number,
  referencePrice: number,
): Figures {
  const z = Math.sqrt(-2 * Math.log(1 - u1)) * Math.cos(2 * Math.PI * u2);
  const raw = Math.exp(Math.log(3e9) + 0.9 * z);
  const cap = Math.min(GENERATED_CAP_MAX, Math.max(GENERATED_CAP_MIN, raw));
  const marketCap = Math.round(cap / 1e7) * 1e7;
  const turnover = 0.002 + u3 * 0.01;
  const averageVolume = Math.max(10_000, Math.round((marketCap / referencePrice) * turnover));
  return { marketCap, averageVolume };
}
