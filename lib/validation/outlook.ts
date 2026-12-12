import type {
  NormalizedMetric,
  NormalizedWarning,
  OutlookPayload,
  RainfallNowcastValue,
  SourceId,
  SourceMeta,
} from "@/lib/domain/outlook";
import {
  API_ENDPOINTS,
  HKO_RAINFALL_NOWCAST_SOURCE_PAGE,
} from "@/lib/api/endpoints";
import { RAINFALL_NOWCAST_SIGNAL_MM } from "@/lib/domain/outlook";
import { OUTLOOK_NUMERIC_RANGES } from "@/lib/domain/outlook";
import { DISTRICTS, isDistrictId, LOCATIONS } from "@/lib/location/districts";
import { classifyOverallStatus } from "@/lib/outlook/status";
import { expectedHealthRisk } from "@/lib/validation/aqhi";
import { isRecord } from "@/lib/validation/common";

const METRIC_STATUSES = new Set([
  "fresh",
  "stale",
  "missing",
  "malformed",
  "notApplicable",
  "failed",
]);
const SOURCE_STATUSES = new Set(["ok", "stale", "unavailable"]);
const EXPECTED_SOURCE_IDS = [
  "weather",
  "warnings",
  "forecast",
  "aqhi",
  "rainfallNowcast",
] as const;
const SOURCE_IDS = new Set<string>(EXPECTED_SOURCE_IDS);
const LOCATION_IDS = new Set(LOCATIONS.map((location) => location.id));
const EXPECTED_SOURCE_URLS = {
  weather: API_ENDPOINTS.weather,
  warnings: API_ENDPOINTS.warnings,
  forecast: API_ENDPOINTS.forecast,
  aqhi: API_ENDPOINTS.aqhi,
  rainfallNowcast: HKO_RAINFALL_NOWCAST_SOURCE_PAGE,
} as const satisfies Record<SourceId, string>;

const isNullableString = (value: unknown): value is string | null =>
  value === null || typeof value === "string";

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

const isIsoTimestamp = (value: unknown): value is string => {
  if (typeof value !== "string") return false;
  const date = new Date(value);
  return (
    Number.isFinite(date.getTime()) && date.toISOString() === value
  );
};

const isNullableIsoTimestamp = (value: unknown): value is string | null =>
  value === null || isIsoTimestamp(value);

const isSourceId = (value: unknown): value is SourceId =>
  typeof value === "string" && SOURCE_IDS.has(value);

function isMetric<T>(
  value: unknown,
  isValue: (candidate: unknown) => candidate is T,
): value is NormalizedMetric<T> {
  if (!isRecord(value)) return false;

  const hasValue = value.value !== null;
  const statusHasValue = value.status === "fresh" || value.status === "stale";

  return (
    typeof value.status === "string" &&
    METRIC_STATUSES.has(value.status) &&
    hasValue === statusHasValue &&
    (!hasValue || isValue(value.value)) &&
    typeof value.label === "string" &&
    isNullableString(value.place) &&
    isNullableIsoTimestamp(value.publishedAt) &&
    isNullableString(value.rawPublishedAt) &&
    typeof value.message === "string"
  );
}

function isSourceMeta(value: unknown): value is SourceMeta {
  if (!isRecord(value) || !isSourceId(value.id)) return false;

  return (
    typeof value.label === "string" &&
    value.url === EXPECTED_SOURCE_URLS[value.id] &&
    typeof value.status === "string" &&
    SOURCE_STATUSES.has(value.status) &&
    isIsoTimestamp(value.retrievedAt) &&
    isNullableIsoTimestamp(value.publishedAt) &&
    isNullableString(value.rawPublishedAt) &&
    isStringArray(value.issues)
  );
}

function isWarning(value: unknown): value is NormalizedWarning {
  if (!isRecord(value)) return false;

  return (
    typeof value.family === "string" &&
    typeof value.code === "string" &&
    typeof value.name === "string" &&
    typeof value.actionCode === "string" &&
    isNullableString(value.type) &&
    isNullableIsoTimestamp(value.issueTime) &&
    isNullableIsoTimestamp(value.updateTime) &&
    isNullableIsoTimestamp(value.expireTime)
  );
}

function sameSourceMeta(left: SourceMeta, right: SourceMeta): boolean {
  return (
    left.id === right.id &&
    left.url === right.url &&
    left.status === right.status &&
    left.retrievedAt === right.retrievedAt &&
    left.publishedAt === right.publishedAt &&
    left.rawPublishedAt === right.rawPublishedAt &&
    left.issues.length === right.issues.length
  );
}

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const isNumberInRange = (
  value: unknown,
  range: Readonly<{ min: number; max: number }>,
): value is number =>
  isFiniteNumber(value) && value >= range.min && value <= range.max;

const isAqhiValue = (
  value: unknown,
): value is { value: number; display: string } =>
  isRecord(value) &&
  Number.isInteger(value.value) &&
  isNumberInRange(value.value, OUTLOOK_NUMERIC_RANGES.aqhi) &&
  value.display === (value.value === 11 ? "10+" : String(value.value));

function hasMatchingAqhiHealthRisk(
  metric: unknown,
  healthRisk: unknown,
): boolean {
  if (!isRecord(metric)) return false;
  if (metric.value === null) return healthRisk === null;
  if (!isRecord(metric.value)) return false;

  const expected = expectedHealthRisk(metric.value.value);
  return expected !== undefined && healthRisk === expected;
}

function validRainfallScope(scope: unknown, hasRain: boolean, wholeGrid = false): boolean {
  if (!isRecord(scope)) return false;
  const { validDistricts, wetDistricts } = scope;
  return (
    isFiniteNumber(validDistricts) && Number.isInteger(validDistricts) &&
    validDistricts > 0 && validDistricts <= DISTRICTS.length &&
    (!wholeGrid || validDistricts === DISTRICTS.length) &&
    isStringArray(wetDistricts) && wetDistricts.every(isDistrictId) &&
    wetDistricts.length <= validDistricts &&
    new Set(wetDistricts).size === wetDistricts.length &&
    (wetDistricts.length > 0) === hasRain
  );
}

function isRainfallNowcastValue(
  value: unknown,
  generatedAt: string,
  publishedAt: string | null,
): value is RainfallNowcastValue {
  if (!isRecord(value) || !Array.isArray(value.periods)) return false;
  if (value.periods.length !== 4) return false;

  const generatedAtMs = Date.parse(generatedAt);
  let previousEnd = Number.NaN;
  for (const [index, period] of value.periods.entries()) {
    if (
      !isRecord(period) ||
      !isIsoTimestamp(period.periodStartAt) ||
      !isIsoTimestamp(period.periodEndAt) ||
      !isNumberInRange(
        period.rainfallMm,
        OUTLOOK_NUMERIC_RANGES.rainfallNowcastMm,
      ) ||
      typeof period.isPartiallyElapsed !== "boolean"
    ) {
      return false;
    }

    const start = Date.parse(period.periodStartAt);
    const end = Date.parse(period.periodEndAt);
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      end - start !== 30 * 60_000 ||
      (index > 0 && start !== previousEnd) ||
      period.isPartiallyElapsed !==
        (start < generatedAtMs && generatedAtMs < end)
    ) {
      return false;
    }
    previousEnd = end;
  }

  if (
    publishedAt !== value.periods[0].periodStartAt ||
    typeof value.coverageEndAt !== "string" ||
    value.coverageEndAt !== value.periods[3].periodEndAt ||
    !Number.isInteger(value.remainingCoverageMinutes) ||
    value.remainingCoverageMinutes !==
      Math.max(
        0,
        Math.min(
          120,
          Math.ceil(
            (Date.parse(value.coverageEndAt) - generatedAtMs) / 60_000,
          ),
        ),
      )
  ) {
    return false;
  }

  let first = -1;
  let last = -1;
  for (const [index, period] of value.periods.entries()) {
    const hasRain =
      Date.parse(period.periodEndAt) > generatedAtMs &&
      period.rainfallMm >= RAINFALL_NOWCAST_SIGNAL_MM;
    if (first === -1) {
      if (hasRain) {
        first = index;
        last = index;
      }
    } else if (hasRain) {
      last = index;
    } else {
      break;
    }
  }
  const expectedWindow =
    first === -1 ? null : { firstPeriodIndex: first, lastPeriodIndex: last };
  if (
    (expectedWindow === null) !== (value.firstRainWindow === null) ||
    (expectedWindow !== null &&
      (!isRecord(value.firstRainWindow) ||
        value.firstRainWindow.firstPeriodIndex !==
          expectedWindow.firstPeriodIndex ||
        value.firstRainWindow.lastPeriodIndex !==
          expectedWindow.lastPeriodIndex))
  ) {
    return false;
  }

  let expectedPeak: number | null = null;
  for (const [index, period] of value.periods.entries()) {
    if (Date.parse(period.periodEndAt) <= generatedAtMs) continue;
    if (
      expectedPeak === null ||
      period.rainfallMm > value.periods[expectedPeak].rainfallMm
    ) {
      expectedPeak = index;
    }
  }

  return value.peakRainPeriodIndex === expectedPeak;
}

/**
 * Runtime boundary for the browser-facing internal route. Even though the
 * server is ours, a truncated proxy response or future contract drift must
 * become the existing retry state instead of crashing React rendering.
 */
export function isOutlookPayload(value: unknown): value is OutlookPayload {
  if (!isRecord(value)) return false;

  if (
    typeof value.status !== "string" ||
    !["ok", "partial", "error"].includes(value.status) ||
    !isIsoTimestamp(value.generatedAt) ||
    !isRecord(value.location) ||
    typeof value.location.id !== "string" ||
    !LOCATION_IDS.has(value.location.id) ||
    typeof value.location.label !== "string" ||
    typeof value.location.localized !== "boolean" ||
    typeof value.location.note !== "string" ||
    !isRecord(value.weather) ||
    !isRecord(value.warnings) ||
    !isRecord(value.forecast) ||
    !isRecord(value.aqhi) ||
    !isRecord(value.rainfallNowcast)
  ) {
    return false;
  }

  const weather = value.weather;
  const warnings = value.warnings;
  const forecast = value.forecast;
  const aqhi = value.aqhi;
  const rainfallNowcast = value.rainfallNowcast;
  const generatedAt = value.generatedAt as string;
  const sources = value.sources;
  if (
    !Array.isArray(sources) ||
    sources.length !== EXPECTED_SOURCE_IDS.length ||
    !sources.every(isSourceMeta)
  ) {
    return false;
  }
  const sourceById = new Map(sources.map((source) => [source.id, source]));
  if (
    sourceById.size !== EXPECTED_SOURCE_IDS.length ||
    !EXPECTED_SOURCE_IDS.every((id) => sourceById.has(id))
  ) {
    return false;
  }

  if (!(
    isMetric(
      weather.conditionIcons,
      (candidate): candidate is number[] =>
        Array.isArray(candidate) && candidate.every(isFiniteNumber),
    ) &&
    isMetric(weather.rainfallMm, (candidate): candidate is number =>
      isNumberInRange(candidate, OUTLOOK_NUMERIC_RANGES.rainfallMm),
    ) &&
    isMetric(weather.temperatureC, (candidate): candidate is number =>
      isNumberInRange(candidate, OUTLOOK_NUMERIC_RANGES.temperatureC),
    ) &&
    isMetric(weather.humidityPercent, (candidate): candidate is number =>
      isNumberInRange(candidate, OUTLOOK_NUMERIC_RANGES.humidityPercent),
    ) &&
    isMetric(weather.uvIndex, (candidate): candidate is number =>
      isNumberInRange(candidate, OUTLOOK_NUMERIC_RANGES.uvIndex),
    ) &&
    Array.isArray(weather.icons) &&
    weather.icons.every(isFiniteNumber) &&
    isStringArray(weather.warningMessages) &&
    isStringArray(weather.specialWeatherTips) &&
    isSourceMeta(weather.source) &&
    weather.source.id === "weather" &&
    Array.isArray(warnings.items) &&
    warnings.items.every(isWarning) &&
    typeof warnings.isSnapshotComplete === "boolean" &&
    isSourceMeta(warnings.source) &&
    warnings.source.id === "warnings" &&
    isMetric(forecast.description, (candidate): candidate is string =>
      typeof candidate === "string",
    ) &&
    isNullableString(forecast.forecastPeriod) &&
    isNullableString(forecast.generalSituation) &&
    isNullableString(forecast.outlook) &&
    isSourceMeta(forecast.source) &&
    forecast.source.id === "forecast" &&
    isMetric(aqhi.aqhi, isAqhiValue) &&
    hasMatchingAqhiHealthRisk(aqhi.aqhi, aqhi.healthRisk) &&
    isSourceMeta(aqhi.source) &&
    aqhi.source.id === "aqhi" &&
    isMetric(
      rainfallNowcast.forecast,
      (candidate): candidate is RainfallNowcastValue =>
        isRainfallNowcastValue(
          candidate,
          generatedAt,
          isRecord(rainfallNowcast.forecast) &&
            typeof rainfallNowcast.forecast.publishedAt === "string"
            ? rainfallNowcast.forecast.publishedAt
            : null,
        ),
    ) &&
    ["fresh", "stale"].includes(
      String(
        isRecord(rainfallNowcast.forecast)
          ? rainfallNowcast.forecast.status
          : "",
      ),
    ) ===
      (isRecord(rainfallNowcast.forecast) &&
        rainfallNowcast.forecast.value !== null) &&
    isSourceMeta(rainfallNowcast.source) &&
    rainfallNowcast.source.id === "rainfallNowcast" &&
    isRecord(rainfallNowcast.forecast) &&
    rainfallNowcast.source.publishedAt ===
      rainfallNowcast.forecast.publishedAt
  )) {
    return false;
  }

  const nestedSources = [
    weather.source,
    warnings.source,
    forecast.source,
    aqhi.source,
    rainfallNowcast.source,
  ];
  const territory = value.location.id === "hong-kong";
  const forecastScope = rainfallNowcast.forecast.value?.rainfallScope;
  if (weather.rainfallScope !== undefined && (
    !territory || weather.rainfallMm.status !== "fresh" ||
    !validRainfallScope(weather.rainfallScope, (weather.rainfallMm.value ?? 0) > 0)
  )) return false;
  if (forecastScope !== undefined && (
    !territory || rainfallNowcast.forecast.status !== "fresh" ||
    !validRainfallScope(forecastScope, !!rainfallNowcast.forecast.value?.firstRainWindow, true)
  )) return false;
  return (
    value.status === classifyOverallStatus(sources) &&
    nestedSources.every((source) => {
      const listed = sourceById.get(source.id);
      return listed !== undefined && sameSourceMeta(source, listed);
    })
  );
}
