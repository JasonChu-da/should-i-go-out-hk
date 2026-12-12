import {
  RAINFALL_NOWCAST_SIGNAL_MM,
  type RainfallNowcastValue,
} from "@/lib/domain/outlook";
import { hongKongWeatherPeriod } from "@/lib/weather-scene/hong-kong-period";
import {
  AQHI_THRESHOLDS,
  COLD_THRESHOLDS,
  getForecastRainLevel,
  getNowcastRainfallPenalty,
  getPenalty,
  HUMIDITY_THRESHOLDS,
  HUMID_HEAT,
  LAUNDRY_FORECAST_PENALTIES,
  RAIN_ADVICE,
  RAINFALL_THRESHOLDS,
  SCORE_CAPS,
  SLOW_DRYING_BELOW_C,
  TEMPERATURE_THRESHOLDS,
  UV_THRESHOLDS,
  WARNING_OVERLAPS,
  WARNING_RULES,
  type WarningRule,
} from "./thresholds";
import type {
  ActivityMode,
  Advice,
  ActiveWarning,
  Evidence,
  EvidenceUnavailableStatus,
  IgnoredFactor,
  ScoreFactor,
  ScoringInput,
  ScoringResult,
  Verdict,
} from "./types";
import { selectAdvice } from "./advice";

const MODE_LABELS: Record<ActivityMode, string> = {
  general: "一般外出",
  exercise: "跑步／踩單車",
  laundry: "晾衫",
};

const STATUS_LABELS: Record<EvidenceUnavailableStatus, string> = {
  stale: "資料可能已過時，因此沒有計分。",
  missing: "資料暫時未有提供，因此沒有計分。",
  failed: "資料暫時無法取得，因此沒有計分。",
  malformed: "資料格式異常，因此沒有計分。",
  notApplicable: "目前時段不適用。",
};

type RainRiskSource = "nowcast" | "observation" | "forecast";

interface RainRiskCandidate {
  source: RainRiskSource;
  penalty: number;
  effectiveStartAt: string | null;
  rainfallMm?: number;
  nowcastPeriodIndex?: number;
  forecastLevel?: NonNullable<ReturnType<typeof getForecastRainLevel>>;
}

const RAIN_SOURCE_ORDER: Record<RainRiskSource, number> = {
  nowcast: 0,
  observation: 1,
  forecast: 2,
};

const isFresh = <T>(evidence: Evidence<T>): evidence is Extract<Evidence<T>, { status: "fresh" }> =>
  evidence.status === "fresh";

function createFactor(
  id: string,
  label: string,
  detail: string,
  penalty: number,
  priority: number,
  recommendation: string | null,
  cap: number | null = null,
): ScoreFactor {
  return { id, label, detail, penalty, cap, priority, recommendation };
}

function formatNumber(value: number): string {
  return Number.isInteger(value)
    ? String(value)
    : String(Number(value.toFixed(2)));
}

function relativeQuarterHour(
  timestamp: string,
  generatedAtMs: number,
): number {
  return Math.max(
    0,
    Math.round((Date.parse(timestamp) - generatedAtMs) / (15 * 60_000)) *
      15,
  );
}

function periodTiming(
  startAt: string,
  endAt: string,
  generatedAtMs: number,
): string {
  if (
    Date.parse(startAt) < generatedAtMs &&
    generatedAtMs < Date.parse(endAt)
  ) {
    return "目前這個半小時預報時段";
  }

  const startMinutes = relativeQuarterHour(startAt, generatedAtMs);
  const endMinutes = relativeQuarterHour(endAt, generatedAtMs);
  return startMinutes === 0
    ? `未來約 ${endMinutes} 分鐘內`
    : `約 ${startMinutes}–${endMinutes} 分鐘內`;
}

function nowcastPlace(input: ScoringInput): string {
  return input.location.id === "hong-kong"
    ? "香港部分地區"
    : input.location.label;
}

function firstNowcastRainSummary(
  input: ScoringInput,
  nowcast: RainfallNowcastValue,
): string | null {
  if (!nowcast.firstRainWindow) return null;
  const first =
    nowcast.periods[nowcast.firstRainWindow.firstPeriodIndex];
  const last = nowcast.periods[nowcast.firstRainWindow.lastPeriodIndex];
  const timing = periodTiming(
    first.periodStartAt,
    last.periodEndAt,
    Date.parse(input.generatedAt),
  );
  return first.isPartiallyElapsed
    ? `${nowcastPlace(input)}目前這個半小時預報時段有降雨訊號`
    : `${nowcastPlace(input)}${timing}可能有雨`;
}

// Advice follows the next relevant rain window even when another source wins the deduction.
function getRainAdvice(
  input: ScoringInput,
  mode: ActivityMode,
  nowcast: RainfallNowcastValue | null,
  forecast: RainRiskCandidate["forecastLevel"],
): Advice | null {
  const recent = isFresh(input.rainfallMm) ? input.rainfallMm.value : 0;
  if (nowcast?.firstRainWindow) {
    const first = nowcast.firstRainWindow.firstPeriodIndex;
    const start = nowcast.periods[first];
    const timing = firstNowcastRainSummary(input, nowcast);
    const later = Date.parse(start.periodStartAt) > Date.parse(input.generatedAt);
    const stronger = nowcast.periods.slice(first + 1).some(period =>
      period.rainfallMm >= RAIN_ADVICE.increaseMinMm &&
      period.rainfallMm >= start.rainfallMm * RAIN_ADVICE.increaseRatio);
    const trend = stronger ? "，其後預測雨量增加" :
      nowcast.firstRainWindow.lastPeriodIndex > first ? "，連續多段都有雨訊號" : "";
    if (mode === "laundry") {
      return later
        ? { kind: "dry", label: "提早收衣", text: `${timing}${trend}。雨前收衣，無人收衣宜在室內晾。` }
        : { kind: "delay", label: "室內晾", text: `${timing}${trend}，宜改在室內晾衣。` };
    }
    if (mode === "exercise") {
      return later
        ? { kind: "shorten", label: "縮短路線", text: `${timing}${trend}，選擇可提早折返的路線。` }
        : { kind: "slippery", label: "留意路滑", text: `${timing}${trend}，留意路滑，必要時改在室內運動。` };
    }
    return { kind: "umbrella", label: later ? "稍後備傘" : "帶傘",
      text: `${timing}${trend}。${stronger ? "可避開雨勢較大的時段，外出請備傘。" : later ? "長時間外出可備傘。" : "外出請帶傘。"}` };
  }
  if (input.rainIcon) {
    const text = "天文台本港圖示有降雨訊號，請核對所在地雨勢。" + (nowcast ? "" : "稍後雨勢未能確認。");
    if (mode === "laundry") return { kind: "dry", label: "留意收衣", text };
    if (mode === "exercise") return { kind: "slippery", label: "留意路況", text };
    return { kind: "umbrella", label: "備傘", text: text + "可備傘出門。" };
  }
  if (!nowcast) {
    const text = "稍後雨勢未能確認，請再查短時預報。";
    if (mode === "general" && recent > 0) return { kind: "umbrella", label: "備傘", text: "近期曾下雨，可備傘。" + text };
    return { kind: "check", label: "再查雨勢", text: text + (mode === "laundry" ? "無人收衣宜在室內晾。" : "") };
  }
  if (mode === "laundry") {
    if (forecast) return { kind: "dry", label: "留意收衣", text: "短時預報未見明顯雨勢，但本港文字預報提及降雨。長時間晾衣要留意收衣。" };
    return recent > 0 ? { kind: "dry", label: "檢查晾架", text: "近期曾下雨，先檢查晾衣位置是否乾爽。" } : null;
  }
  if (recent >= RAIN_ADVICE.recentHighMm && mode === "general") {
    return { kind: "umbrella", label: "留意積水", text: "近期雨量較多，留意路面積水，可備傘並再查雨勢。" };
  }
  return recent > 0 ? { kind: "slippery", label: "留意路滑", text: "近期曾下雨，路面可能仍然濕滑。短時預報暫未見明顯雨勢。" } : null;
}

function describeNowcastCandidate(
  input: ScoringInput,
  mode: ActivityMode,
  nowcast: RainfallNowcastValue,
  candidate: RainRiskCandidate,
): string {
  const period = nowcast.periods[candidate.nowcastPeriodIndex ?? 0];
  const generatedAtMs = Date.parse(input.generatedAt);
  const firstSummary =
    firstNowcastRainSummary(input, nowcast) ??
    `${nowcastPlace(input)}有短期降雨訊號`;
  const timing = periodTiming(
    period.periodStartAt,
    period.periodEndAt,
    generatedAtMs,
  );
  const amount = formatNumber(period.rainfallMm);
  const firstWindow = nowcast.firstRainWindow;
  const index = candidate.nowcastPeriodIndex ?? 0;
  const isInFirstWindow =
    firstWindow !== null &&
    index >= firstWindow.firstPeriodIndex &&
    index <= firstWindow.lastPeriodIndex;
  const driverIsPeak = index === nowcast.peakRainPeriodIndex;
  let driverDetail = isInFirstWindow && driverIsPeak
    ? `${timing}最高半小時預測雨量約 ${amount} 毫米`
    : `主要扣分時段為${timing}，完整半小時預測雨量約 ${amount} 毫米`;

  if (period.isPartiallyElapsed) {
    driverDetail += "；這是完整半小時的累計預測，部分時段已經過去";
  }

  const peakIndex = nowcast.peakRainPeriodIndex;
  if (
    peakIndex !== null &&
    peakIndex !== candidate.nowcastPeriodIndex &&
    nowcast.periods[peakIndex].rainfallMm >= RAINFALL_NOWCAST_SIGNAL_MM
  ) {
    const peak = nowcast.periods[peakIndex];
    driverDetail += `；${periodTiming(
      peak.periodStartAt,
      peak.periodEndAt,
      generatedAtMs,
    )}最高半小時預測雨量約 ${formatNumber(peak.rainfallMm)} 毫米`;
  }

  return `${firstSummary}；${driverDetail}，${MODE_LABELS[mode]}扣 ${candidate.penalty} 分。`;
}

function selectRainRiskCandidate(
  candidates: RainRiskCandidate[],
): RainRiskCandidate | undefined {
  return [...candidates].sort((left, right) => {
    if (left.penalty !== right.penalty) {
      return right.penalty - left.penalty;
    }
    const leftKnown = left.effectiveStartAt !== null;
    const rightKnown = right.effectiveStartAt !== null;
    if (leftKnown !== rightKnown) return leftKnown ? -1 : 1;
    if (left.effectiveStartAt && right.effectiveStartAt) {
      const timeDifference =
        Date.parse(left.effectiveStartAt) -
        Date.parse(right.effectiveStartAt);
      if (timeDifference !== 0) return timeDifference;
    }
    return RAIN_SOURCE_ORDER[left.source] - RAIN_SOURCE_ORDER[right.source];
  })[0];
}

function deriveWarningFamily(warning: ActiveWarning): string {
  if (warning.family) return warning.family;
  if (warning.code.startsWith("WRAIN")) return "WRAIN";
  if (warning.code.startsWith("TC")) return "WTCSGNL";
  if (warning.code.startsWith("WFIRE")) return "WFIRE";
  return warning.code;
}

function warningWeight(rule: WarningRule | undefined, mode: ActivityMode): number {
  if (!rule) return 70;
  if (rule.cap !== undefined) return 100 + (10 - rule.cap);
  return rule.penalties[mode];
}

function deduplicateWarnings(warnings: ActiveWarning[], mode: ActivityMode): ActiveWarning[] {
  const byFamily = new Map<string, ActiveWarning>();

  for (const warning of warnings) {
    if (warning.actionCode === "CANCEL") continue;
    const family = deriveWarningFamily(warning);
    const current = byFamily.get(family);
    if (!current) {
      byFamily.set(family, warning);
      continue;
    }

    const currentWeight = warningWeight(WARNING_RULES[current.code], mode);
    const candidateWeight = warningWeight(WARNING_RULES[warning.code], mode);
    if (candidateWeight > currentWeight) byFamily.set(family, warning);
  }

  return [...byFamily.values()];
}

function addIgnored(
  ignored: IgnoredFactor[],
  id: string,
  label: string,
  evidence: Evidence<unknown>,
): void {
  if (evidence.status === "fresh" || evidence.status === "notApplicable") return;
  ignored.push({
    id,
    label,
    status: evidence.status,
    message: evidence.reason ?? STATUS_LABELS[evidence.status],
  });
}

function verdictForScore(score: number): { verdict: Verdict; label: string } {
  if (score >= 8) return { verdict: "suitable", label: "適合出門" };
  if (score >= 4) return { verdict: "prepare", label: "可以出門，但需要準備" };
  return { verdict: "avoid", label: "不建議戶外活動" };
}

function unavailableResult(ignoredFactors: IgnoredFactor[], rainForecastAvailable: boolean): ScoringResult {
  const text = "請稍後重試，並查看香港天文台的最新天氣及警告。";
  return {
    score: null,
    verdict: "unavailable",
    verdictLabel: "資料不足，暫未能評分",
    summary: "目前沒有足夠的新鮮資料評估這個模式。",
    actions: [{ kind: "check", label: "稍後再查", text }],
    rainForecastAvailable,
    recommendations: [text],
    factors: [],
    ignoredFactors,
    isLimited: true,
  };
}

export function scoreOutlook(input: ScoringInput, mode: ActivityMode): ScoringResult {
  const factors: ScoreFactor[] = [];
  const ignoredFactors: IgnoredFactor[] = [];
  let coreFreshCount = 0;
  const freshNowcast = isFresh(input.rainfallNowcast) &&
    Date.parse(input.rainfallNowcast.value.coverageEndAt) > Date.parse(input.generatedAt)
    ? input.rainfallNowcast.value : null;
  let rainAdvice: Advice | null = null;

  const applyRainRisk = (): void => {
    const candidates: RainRiskCandidate[] = [];

    if (isFresh(input.rainfallMm)) {
      coreFreshCount += 1;
      const value = input.rainfallMm.value;
      if (value > 0) {
        candidates.push({
          source: "observation",
          penalty: getPenalty(RAINFALL_THRESHOLDS, value, mode),
          effectiveStartAt: input.generatedAt,
          rainfallMm: value,
        });
      }
    } else {
      addIgnored(ignoredFactors, "rainfall", "雨量", input.rainfallMm);
    }

    if (freshNowcast) {
      const generatedAtMs = Date.parse(input.generatedAt);
      for (const [index, period] of freshNowcast.periods.entries()) {
        const endAtMs = Date.parse(period.periodEndAt);
        if (
          endAtMs <= generatedAtMs ||
          period.rainfallMm < RAINFALL_NOWCAST_SIGNAL_MM
        ) {
          continue;
        }

        const startAtMs = Date.parse(period.periodStartAt);
        const effectiveStartAt =
          startAtMs <= generatedAtMs
            ? input.generatedAt
            : period.periodStartAt;
        candidates.push({
          source: "nowcast",
          penalty: getNowcastRainfallPenalty(
            period.rainfallMm,
            Date.parse(effectiveStartAt) - generatedAtMs <= 60 * 60_000,
            mode,
          ),
          effectiveStartAt,
          rainfallMm: period.rainfallMm,
          nowcastPeriodIndex: index,
        });
      }
    }

    if (mode === "laundry") {
      if (isFresh(input.forecastDescription)) {
        coreFreshCount += 1;
        const forecastLevel = getForecastRainLevel(
          input.forecastDescription.value,
          input.forecastPeriod,
        );
        if (forecastLevel) {
          candidates.push({
            source: "forecast",
            penalty: LAUNDRY_FORECAST_PENALTIES[freshNowcast ? "withNowcast" : "withoutNowcast"][forecastLevel],
            effectiveStartAt: null,
            forecastLevel,
          });
        }
      } else {
        addIgnored(
          ignoredFactors,
          "forecast",
          "本港天氣預報",
          input.forecastDescription,
        );
      }
    }

    const selected = selectRainRiskCandidate(candidates);
    const forecast = candidates.find(candidate => candidate.source === "forecast");
    rainAdvice = getRainAdvice(input, mode, freshNowcast, forecast?.forecastLevel);
    if (!selected) return;

    let label: string;
    let detail: string;
    if (selected.source === "nowcast" && freshNowcast) {
      label = "短期降雨風險上升";
      detail = describeNowcastCandidate(
        input,
        mode,
        freshNowcast,
        selected,
      );
    } else if (selected.source === "observation") {
      label = "過去一小時錄得雨量";
      detail = `過去一小時${input.location.id === "hong-kong" ? "各區最高" : "錄得"} ${formatNumber(selected.rainfallMm ?? 0)} 毫米，按雨後影響扣 ${selected.penalty} 分。`;
      const futureSummary =
        freshNowcast &&
        firstNowcastRainSummary(input, freshNowcast);
      if (futureSummary) detail += ` ${futureSummary}。`;
    } else {
      label =
        selected.forecastLevel === "heavy"
          ? "預報雨勢較大"
          : "預報有驟雨或雷暴";
      detail = `本港文字預報提及雨勢，${selected.penalty ? `晾衫扣 ${selected.penalty} 分` : "時段或範圍有限，只作提醒"}。`;
      const futureSummary =
        freshNowcast &&
        firstNowcastRainSummary(input, freshNowcast);
      if (futureSummary) detail += ` ${futureSummary}。`;
    }

    const supportingObservation = candidates.find(
      (candidate) => candidate.source === "observation",
    );
    if (
      selected.source !== "observation" &&
      supportingObservation?.rainfallMm !== undefined
    ) {
      detail += ` 過去一小時亦錄得 ${formatNumber(supportingObservation.rainfallMm)} 毫米，只作輔助證據。`;
    }
    if (selected.source !== "forecast" && forecast) {
      detail += ` 本港預報亦提及${forecast.forecastLevel === "heavy" ? "較大雨勢" : "雨勢"}，只作輔助證據。`;
    }

    factors.push(
      createFactor(
        "rain-risk",
        label,
        detail,
        selected.penalty,
        riskPriority(selected.penalty, 7),
        rainAdvice?.text ?? null,
      ),
    );
  };

  // Rank non-warning factors by severity. Use the kind of risk only to break ties.
  function riskPriority(penalty: number, tie: number) {
    return 300 + penalty * 30 + tie;
  }

  applyRainRisk();

  const temperature = isFresh(input.temperatureC) ? input.temperatureC.value : null;
  const humidity = isFresh(input.humidityPercent) ? input.humidityPercent.value : null;
  if (temperature === null) addIgnored(ignoredFactors, "temperature", "氣溫", input.temperatureC);
  else coreFreshCount += 1;

  if (mode !== "general" || (temperature !== null && temperature >= HUMID_HEAT.temperature)) {
    if (humidity === null) addIgnored(ignoredFactors, "humidity", "濕度", input.humidityPercent);
    else coreFreshCount += 1;
  }
  const humidityPenalty = humidity === null ? 0 : getPenalty(HUMIDITY_THRESHOLDS, humidity, mode);
  if (mode === "laundry") {
    const night = hongKongWeatherPeriod(input.generatedAt) === "night";
    const cool = temperature !== null && temperature < SLOW_DRYING_BELOW_C;
    if (humidity !== null && humidityPenalty > 0) {
      factors.push(createFactor(
        "humidity", "濕度偏高",
        `相對濕度 ${formatNumber(humidity)}%，衣物較難乾，扣 ${humidityPenalty} 分。`,
        humidityPenalty, riskPriority(humidityPenalty, 3),
        "空氣潮濕，選擇通風位置晾衣，預留較長時間。",
      ));
    }
    if (night || cool) {
      const reason = [night && "夜間缺少日照", cool && `氣溫只有 ${formatNumber(temperature)}°C`]
        .filter(Boolean).join("，");
      factors.push(createFactor(
        "drying", "乾衣較慢", `${reason}，衣物可能較慢乾，扣 1 分。`, 1, riskPriority(1, 1),
        humidityPenalty ? null : "選擇通風位置晾衣，預留較長時間。",
      ));
    }
  } else {
    if (temperature !== null) {
      const cold = COLD_THRESHOLDS.find(rule => temperature < rule.below);
      if (cold) {
        factors.push(createFactor(
          "cold", cold.penalty >= 2 ? "天氣寒冷" : "天氣較涼",
          `氣溫 ${formatNumber(temperature)}°C，${cold.penalty ? `扣 ${cold.penalty} 分` : "只作穿衣提示"}。`,
          cold.penalty, riskPriority(cold.penalty, 4), cold.recommendation,
        ));
      }
    }

    const heat = temperature === null ? 0 : getPenalty(TEMPERATURE_THRESHOLDS, temperature, mode);
    const humidHeat = temperature !== null && temperature >= HUMID_HEAT.temperature &&
      humidity !== null && humidity >= HUMID_HEAT.humidity;
    if (temperature !== null && humidity !== null && (humidHeat || (heat > 0 && humidityPenalty > 0))) {
      const penalty = Math.max(heat, humidityPenalty) + (humidHeat ? HUMID_HEAT.extra[mode] : 0);
      factors.push(createFactor(
        "heat-humidity", "又熱又潮濕",
        `氣溫 ${formatNumber(temperature)}°C，相對濕度 ${formatNumber(humidity)}%，合計扣 ${penalty} 分。`,
        penalty, riskPriority(penalty, 5), "降低活動強度、補充水分，並安排更多陰涼處休息。",
      ));
    } else if (temperature !== null && heat > 0) {
      factors.push(createFactor(
        "temperature", "天氣炎熱", `氣溫 ${formatNumber(temperature)}°C，扣 ${heat} 分。`,
        heat, riskPriority(heat, 4), "補充水分、減少曝曬，感到不適便到陰涼地方休息。",
      ));
    } else if (humidity !== null && humidityPenalty > 0) {
      factors.push(createFactor(
        "humidity", "濕度偏高", `相對濕度 ${formatNumber(humidity)}%，扣 ${humidityPenalty} 分。`,
        humidityPenalty, riskPriority(humidityPenalty, 3), "空氣潮濕，降低活動強度並多休息。",
      ));
    }

    if (isFresh(input.uvIndex)) {
      coreFreshCount += 1;
      const value = input.uvIndex.value;
      const rule = UV_THRESHOLDS.find(rule => value >= rule.min);
      if (rule) {
        const penalty = rule.penalties[mode];
        factors.push(createFactor(
          "uv", rule.label,
          `紫外線指數 ${formatNumber(value)}，${penalty ? `扣 ${penalty} 分` : "只作防曬提示"}。`,
          penalty, riskPriority(penalty, 2), rule.recommendation,
        ));
      }
    } else {
      addIgnored(ignoredFactors, "uv", "紫外線", input.uvIndex);
    }

    if (isFresh(input.aqhi)) {
      coreFreshCount += 1;
      const { value, display } = input.aqhi.value;
      const rule = AQHI_THRESHOLDS.find(rule => value >= rule.min);
      if (rule && rule.penalties[mode] > 0) {
        const penalty = rule.penalties[mode];
        factors.push(createFactor(
          "aqhi", rule.label, `空氣質素健康指數 ${display}，${MODE_LABELS[mode]}扣 ${penalty} 分。`,
          penalty, riskPriority(penalty, 6), rule.recommendation,
        ));
      }
    } else {
      addIgnored(ignoredFactors, "aqhi", "空氣質素", input.aqhi);
    }
  }

  if (isFresh(input.warnings)) {
    const warnings = deduplicateWarnings(input.warnings.value, mode);
    if (warnings.length > 0) coreFreshCount += 1;

    for (const warning of warnings) {
      const rule = WARNING_RULES[warning.code];
      if (!rule) {
        factors.push(
          createFactor(
            `warning-${warning.code}`,
            warning.name || "未能識別的生效警告",
            "有未能識別的生效警告，分數最高為 3。",
            0,
            1000,
            "先查看香港天文台的最新警告詳情，再決定是否外出。",
            SCORE_CAPS.unknownWarning,
          ),
        );
        continue;
      }

      const id = `warning-${warning.code}`;
      const group = WARNING_OVERLAPS.find(ids => ids.includes(id));
      const related = group ? factors.filter(f => group.includes(f.id)) : [];
      const counted = related.reduce((sum, factor) => sum + factor.penalty, 0);
      const penalty = Math.max(0, rule.penalties[mode] - counted);
      const cap = rule.cap ?? null;
      let detail = `${warning.name}現正生效，${MODE_LABELS[mode]}扣 ${penalty} 分。`;
      if (cap !== null) {
        detail = `${warning.name}現正生效，分數最高為 ${cap}。`;
      } else if (counted > 0 && rule.penalties[mode] > 0) {
        const note = penalty ? `只補扣 ${penalty} 分` : "不重複扣分";
        detail = `${warning.name}現正生效，同類風險已扣 ${counted} 分，${note}。`;
      }
      for (const factor of related) {
        if (!factor.id.startsWith("warning-") && rule.penalties[mode] > 0) factor.recommendation = null;
      }
      factors.push(
        createFactor(
          id,
          warning.name,
          detail,
          penalty,
          cap === null ? 800 + rule.penalties[mode] : 1100,
          rule.recommendation,
          cap,
        ),
      );
    }

    if (!input.warningsConfirmed) {
      factors.push(
        createFactor(
          "warning-snapshot-incomplete",
          "未能完整確認目前天氣警告",
          "至少一項警告資料過期或格式異常，分數最高為 3。",
          0,
          1060,
          "先查看香港天文台的最新警告詳情，再決定是否外出。",
          SCORE_CAPS.warningSnapshotIncomplete,
        ),
      );
    }
  } else {
    addIgnored(ignoredFactors, "warnings", "天氣警告", input.warnings);
    factors.push(
      createFactor(
        "warning-unavailable",
        "未能確認目前天氣警告",
        "警告資料未能確認，以下只按可用資料評估，分數最高為 7。",
        0,
        1050,
        "先查看香港天文台的最新警告，再決定是否外出。",
        SCORE_CAPS.warningUnavailable,
      ),
    );
  }

  const unavailableNonWarningFactors = ignoredFactors.filter(
    (factor) => factor.id !== "warnings",
  );
  if (unavailableNonWarningFactors.length > 0) {
    factors.push(
      createFactor(
        "incomplete-evidence",
        "部分評估資料未能使用",
        `有 ${unavailableNonWarningFactors.length} 項相關資料缺失、異常或過時，分數最高為 7。`,
        0,
        350,
        "結果只按已確認資料評估；請稍後重試並留意官方最新資料。",
        SCORE_CAPS.incompleteEvidence,
      ),
    );
  }

  if (coreFreshCount === 0) return unavailableResult(ignoredFactors, !!freshNowcast);

  const totalPenalty = factors.reduce((sum, factor) => sum + factor.penalty, 0);
  const rawScore = Math.max(0, Math.min(10, 10 - totalPenalty));
  const caps = factors.flatMap((factor) => (factor.cap === null ? [] : [factor.cap]));
  const score = Math.min(rawScore, ...caps, 10);
  const sortedFactors = [...factors].sort(
    (left, right) => right.priority - left.priority || right.penalty - left.penalty,
  );
  const primaryFactor = sortedFactors[0];
  const verdict = verdictForScore(score);
  const actions = selectAdvice(sortedFactors, rainAdvice, mode, verdict.verdict);
  const rainWarning = factors.some(f => f.id.startsWith("warning-WRAIN") || f.id === "warning-WTS");
  const rainNotice = freshNowcast && !freshNowcast.firstRainWindow
    ? rainWarning ? "暴雨或雷暴警告仍生效，請以最新警告為準。"
      : input.rainIcon ? "本港天氣圖示仍有降雨訊號，局部雨勢可能與格點預報不同。" : undefined
    : undefined;
  return {
    score,
    verdict: verdict.verdict,
    verdictLabel: verdict.label,
    summary: primaryFactor?.detail ?? "現有已確認資料未見明顯不利因素。",
    actions,
    rainForecastAvailable: !!freshNowcast,
    rainNotice,
    recommendations: actions.map(action => action.text),
    factors: sortedFactors,
    ignoredFactors,
    isLimited:
      ignoredFactors.length > 0 ||
      !isFresh(input.warnings) ||
      !input.warningsConfirmed,
  };
}
