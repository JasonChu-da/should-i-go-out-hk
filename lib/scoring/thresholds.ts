import type { ActivityMode } from "./types";

export type ModeValues = Readonly<Record<ActivityMode, number>>;

export interface NumericThreshold {
  min: number;
  penalties: ModeValues;
}

const modeValues = (general: number, exercise: number, laundry: number): ModeValues => ({
  general,
  exercise,
  laundry,
});

/** Residual effects of past rain. Upcoming rain is assessed separately. */
export const RAINFALL_THRESHOLDS: readonly NumericThreshold[] = [
  { min: 30, penalties: modeValues(7, 8, 5) },
  { min: 10, penalties: modeValues(4, 6, 3) },
  { min: 2.5, penalties: modeValues(2, 3, 2) },
  { min: Number.MIN_VALUE, penalties: modeValues(1, 1, 1) },
];

export const RAIN_ADVICE = { recentHighMm: 10, increaseMinMm: 2.5, increaseRatio: 2 };
export const LAUNDRY_FORECAST_PENALTIES = {
  withNowcast: { heavy: 3, showers: 1, later: 0 },
  withoutNowcast: { heavy: 7, showers: 3, later: 0 },
};

export interface NowcastRainfallThreshold {
  min: number;
  withinOneHour: ModeValues;
  later: ModeValues;
}

/**
 * Site decision rules, not official HKO warning categories. Only the highest
 * applicable period is used, so four half-hour periods never stack penalties.
 */
export const NOWCAST_RAINFALL_THRESHOLDS: readonly NowcastRainfallThreshold[] =
  [
    {
      min: 5,
      withinOneHour: modeValues(3, 5, 9),
      later: modeValues(2, 3, 7),
    },
    {
      min: 2.5,
      withinOneHour: modeValues(2, 3, 8),
      later: modeValues(1, 2, 6),
    },
    {
      min: 0.5,
      withinOneHour: modeValues(1, 2, 7),
      later: modeValues(0, 1, 5),
    },
  ];

export const TEMPERATURE_THRESHOLDS: readonly NumericThreshold[] = [
  { min: 35, penalties: modeValues(5, 8, 0) },
  { min: 33, penalties: modeValues(3, 6, 0) },
  { min: 30, penalties: modeValues(1, 3, 0) },
  { min: 28, penalties: modeValues(1, 2, 0) },
];

// Site comfort and drying rules, independent of official warning criteria.
export const COLD_THRESHOLDS = [
  { below: 10, penalty: 3, recommendation: "氣溫低，穿足禦寒衣物，避免長時間吹冷風。" },
  { below: 13, penalty: 2, recommendation: "天氣寒冷，出門前加穿保暖衣物。" },
  { below: 16, penalty: 1, recommendation: "天氣較冷，帶備外套保暖。" },
  { below: 20, penalty: 0, recommendation: "天氣稍涼，怕冷可帶薄外套。" },
] as const;

export const HUMID_HEAT = { temperature: 33, humidity: 85, extra: modeValues(1, 2, 0) };
export const SLOW_DRYING_BELOW_C = 16;

export const HUMIDITY_THRESHOLDS: readonly NumericThreshold[] = [
  { min: 95, penalties: modeValues(0, 3, 5) },
  { min: 85, penalties: modeValues(0, 2, 3) },
  { min: 70, penalties: modeValues(0, 0, 1) },
];

interface ExposureThreshold extends NumericThreshold {
  label: string;
  recommendation: string;
}

export const UV_THRESHOLDS: readonly ExposureThreshold[] = [
  {
    min: 11, penalties: modeValues(3, 6, 0), label: "避免曝曬",
    recommendation: "紫外線極高，避免中午在陽光下活動，外出時留在遮蔭處並做好防曬。",
  },
  {
    min: 8, penalties: modeValues(2, 4, 0), label: "避開烈日",
    recommendation: "紫外線甚高，盡量避免中午曝曬，選擇有遮蔭的路線並做好防曬。",
  },
  {
    min: 6, penalties: modeValues(1, 2, 0), label: "加強防曬",
    recommendation: "紫外線高，戴帽及塗防曬液，中午選擇有遮蔭的地方活動。",
  },
  {
    min: 3, penalties: modeValues(0, 1, 0), label: "防曬",
    recommendation: "中午在戶外宜選擇有遮蔭的地方，戴帽及塗防曬液。",
  },
];

export const AQHI_THRESHOLDS: readonly ExposureThreshold[] = [
  {
    min: 11, penalties: modeValues(5, 10, 0), label: "少留戶外",
    recommendation: "盡量減少戶外逗留和體力消耗。兒童、長者及心肺病患者應避免在戶外逗留及用力活動。",
  },
  {
    min: 8, penalties: modeValues(3, 7, 0), label: "減少戶外活動",
    recommendation: "減少戶外逗留和體力消耗，尤其在交通繁忙的地方。兒童、長者及心肺病患者應盡量減少戶外活動。",
  },
  {
    min: 7, penalties: modeValues(1, 3, 0), label: "敏感者留意",
    recommendation: "兒童、長者及心肺病患者宜減少戶外逗留和體力消耗，尤其在交通繁忙的地方。",
  },
  {
    min: 4, penalties: modeValues(0, 1, 0), label: "留意不適",
    recommendation: "心肺病患者如感不適，可考慮降低戶外運動強度。",
  },
];

// Independent warnings remain additive. Within a group only the largest penalty applies.
export const WARNING_OVERLAPS = [
  ["warning-WHOT", "temperature", "heat-humidity", "humidity"],
  ["warning-WCOLD", "warning-WFROST", "cold", "drying"],
  ["warning-WRAINR", "warning-WRAINA", "rain-risk"],
  ["warning-WMSGNL", "warning-TC1", "warning-TC3"],
];

export interface WarningRule {
  penalties: ModeValues;
  cap?: number;
  recommendation: string;
}

const STAY_INDOORS = "留在安全室內，並遵從香港天文台及政府的最新指示。";

export const WARNING_RULES: Readonly<Record<string, WarningRule>> = {
  WRAINB: { penalties: modeValues(0, 0, 0), cap: 1, recommendation: STAY_INDOORS },
  TC8NE: { penalties: modeValues(0, 0, 0), cap: 1, recommendation: STAY_INDOORS },
  TC8SE: { penalties: modeValues(0, 0, 0), cap: 1, recommendation: STAY_INDOORS },
  TC8NW: { penalties: modeValues(0, 0, 0), cap: 1, recommendation: STAY_INDOORS },
  TC8SW: { penalties: modeValues(0, 0, 0), cap: 1, recommendation: STAY_INDOORS },
  TC9: { penalties: modeValues(0, 0, 0), cap: 1, recommendation: STAY_INDOORS },
  TC10: { penalties: modeValues(0, 0, 0), cap: 1, recommendation: STAY_INDOORS },
  WTMW: { penalties: modeValues(0, 0, 0), cap: 1, recommendation: "遠離岸邊，前往內陸或高地，遵從政府最新疏散指示。" },
  WRAINR: {
    penalties: modeValues(7, 8, 9),
    recommendation: "避免不必要的戶外活動，留意水浸及交通情況。",
  },
  WRAINA: {
    penalties: modeValues(4, 6, 7),
    recommendation: "留意雨勢及交通情況，戶外運動或晾衣宜改期。",
  },
  WTS: {
    penalties: modeValues(4, 7, 7),
    recommendation: "雷暴期間遠離空曠地方、高地及水邊。",
  },
  TC3: {
    penalties: modeValues(4, 7, 5),
    recommendation: "避免踩單車，並遠離棚架、招牌及當風位置。",
  },
  TC1: {
    penalties: modeValues(1, 2, 1),
    recommendation: "留意熱帶氣旋最新消息，出門前再檢查交通安排。",
  },
  WMSGNL: {
    penalties: modeValues(3, 5, 3),
    recommendation: "避開當風位置；踩單車及高地活動宜改期。",
  },
  WHOT: {
    penalties: modeValues(3, 5, 0),
    recommendation: "補充水分、減少曝曬，避免長時間高強度活動。",
  },
  WCOLD: {
    penalties: modeValues(3, 3, 1),
    recommendation: "穿著足夠禦寒衣物，留意長者及慢性病患者。",
  },
  WFNTSA: {
    penalties: modeValues(3, 5, 3),
    recommendation: "新界北部可能水浸，遠離河道及低窪地方。",
  },
  WL: {
    penalties: modeValues(3, 5, 2),
    recommendation: "避免斜坡、山徑及可能有山泥傾瀉風險的地方。",
  },
  WFROST: {
    penalties: modeValues(1, 2, 1),
    recommendation: "新界北部及高地注意低溫與路面結冰風險。",
  },
  WFIREY: {
    penalties: modeValues(0, 1, 0),
    recommendation: "郊外活動切勿生火，並小心處理火種。",
  },
  WFIRER: {
    penalties: modeValues(1, 2, 0),
    recommendation: "避免郊外生火，並提高山火警覺。",
  },
};

export const SCORE_CAPS = {
  incompleteEvidence: 7,
  warningUnavailable: 7,
  warningSnapshotIncomplete: 3,
  unknownWarning: 3,
} as const;

export const FORECAST_RAIN_PATTERNS = {
  heavy: ["雨勢較大", "雨勢頗大", "大雨", "暴雨", "狂風雷暴"],
  showers: ["驟雨", "有雨", "雷雨", "雷暴"],
} as const;

export function getPenalty(
  thresholds: readonly NumericThreshold[],
  value: number,
  mode: ActivityMode,
): number {
  return thresholds.find((threshold) => value >= threshold.min)?.penalties[mode] ?? 0;
}

export function getNowcastRainfallPenalty(
  rainfallMm: number,
  withinOneHour: boolean,
  mode: ActivityMode,
): number {
  const threshold =
    rainfallMm > 5
      ? NOWCAST_RAINFALL_THRESHOLDS[0]
      : NOWCAST_RAINFALL_THRESHOLDS.slice(1).find(
          (candidate) => rainfallMm >= candidate.min,
        );
  return threshold
    ? (withinOneHour ? threshold.withinOneHour : threshold.later)[mode]
    : 0;
}

/** Only clear near-term clauses can affect drying. Preserve the full text for reading. */
export function getForecastRainLevel(text: string, period?: string | null): "heavy" | "showers" | "later" | null {
  const tomorrow = /明日|明天|明早|明晚|後日|未來數天/;
  if (period && tomorrow.test(period) && !/今日|今天|本日|今晚/.test(period)) return null;
  let level: "showers" | "later" | null = null;
  for (const clause of text.split(tomorrow, 1)[0].split(/[，。；、\n]/)) {
    if (/沒有|無雨|無驟雨|不會|未見|已停|減少|減弱|轉晴/.test(clause)) continue;
    const heavy = FORECAST_RAIN_PATTERNS.heavy.some(phrase => clause.includes(phrase));
    if (!heavy && !FORECAST_RAIN_PATTERNS.showers.some(phrase => clause.includes(phrase))) continue;
    if (/初時|稍後|今晚|晚上|一兩陣|零星/.test(clause)) level ??= "later";
    else if (heavy) return "heavy";
    else level = "showers";
  }
  return level;
}
