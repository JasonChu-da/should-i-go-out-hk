import type { NormalizedMetric, OutlookPayload, SourceMeta } from "@/lib/domain/outlook";
import { assessFreshness, FRESHNESS_THRESHOLDS_MS as limits } from "@/lib/freshness";
import { analyzePeriods } from "@/lib/normalization/rainfall-nowcast";
import { createUnavailableMetric } from "@/lib/normalization/shared";
import { isUvNightTime } from "@/lib/normalization/weather";
import { classifyOverallStatus } from "./status";

// Recompute in server time. Keep the original response untouched, including its
// publication and retrieval times. A boundary itself is still fresh.
export function reassessOutlook(snapshot: OutlookPayload, nowMs: number) {
  const now = new Date(nowMs);
  const data = structuredClone(snapshot);
  const { weather, warnings, forecast, aqhi, rainfallNowcast } = data;
  data.generatedAt = now.toISOString();
  let nextCheckMs = 60_000 - nowMs % 60_000;

  function expired(timestamp: string | null, limit: number) {
    if (!timestamp || assessFreshness(timestamp, nowMs, limit) !== "fresh") return true;
    nextCheckMs = Math.min(nextCheckMs, Date.parse(timestamp) + limit + 1 - nowMs);
    return false;
  }

  function check(source: SourceMeta, metrics: NormalizedMetric<unknown>[]) {
    if (source.status !== "ok") return;
    for (const metric of metrics) {
      if (metric.status !== "fresh" || !expired(metric.publishedAt, limits[source.id])) continue;
      metric.status = "stale";
      metric.message = "資料可能已過時，不會用於計分。";
      source.issues.push(metric.label + "已過時");
    }
    if (!metrics.some(metric => metric.status === "fresh") &&
        metrics.some(metric => metric.status === "stale")) source.status = "stale";
  }

  const night = isUvNightTime(now);
  if (night && !isUvNightTime(new Date(snapshot.generatedAt))) {
    weather.uvIndex = createUnavailableMetric("紫外線指數", "notApplicable", "夜間沒有適用的紫外線指數觀測。");
  } else if (!night && weather.uvIndex.status === "notApplicable") {
    weather.uvIndex = createUnavailableMetric("紫外線指數", "missing", "日間紫外線指數資料暫時未有提供。");
  }
  check(weather.source, [weather.conditionIcons, weather.temperatureC,
    weather.humidityPercent, weather.rainfallMm, weather.uvIndex]);
  check(forecast.source, [forecast.description]);
  check(aqhi.source, [aqhi.aqhi]);
  check(rainfallNowcast.source, [rainfallNowcast.forecast]);
  const prediction = rainfallNowcast.forecast.value;
  if (prediction) Object.assign(prediction, analyzePeriods(prediction.periods, now));
  if (weather.rainfallMm.status !== "fresh") delete weather.rainfallScope;
  if (prediction && rainfallNowcast.forecast.status !== "fresh") delete prediction.rainfallScope;

  const warningSource = warnings.source;
  if (warningSource.status === "ok" && expired(warningSource.retrievedAt, limits.warnings)) {
    warningSource.status = "stale";
  }
  warnings.items = warningSource.status === "ok"
    ? warnings.items.filter(item => !item.expireTime || Date.parse(item.expireTime) >= nowMs)
    : [];
  for (const item of warnings.items) {
    if (item.expireTime) nextCheckMs = Math.min(nextCheckMs, Date.parse(item.expireTime) + 1 - nowMs);
  }
  const warningExpired = warnings.items.length !== snapshot.warnings.items.length;
  if (warningExpired) {
    warnings.isSnapshotComplete = false;
    warningSource.issues.push("警告已過期，須重新核實。");
  }

  data.sources = [weather.source, warningSource, forecast.source, aqhi.source, rainfallNowcast.source];
  data.status = classifyOverallStatus(data.sources);
  return { data, nextCheckMs, warningExpired };
}
