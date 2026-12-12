import { expect, test } from "vitest";
import { buildOutlookFixture } from "../e2e/fixtures/outlook";
import { FRESHNESS_THRESHOLDS_MS } from "@/lib/freshness";
import { reassessOutlook } from "@/lib/outlook/reassess";
import { toScoringInput } from "@/lib/outlook/scoring-input";
import { scoreOutlook } from "@/lib/scoring/score";
import { deriveWeatherScene } from "@/lib/weather-scene/derive-weather-scene";

const minute = 60_000;
const start = Date.parse(buildOutlookFixture().generatedAt);

test("逐個觀測獨立過時，不改寫原有快照或把未到期項目一起捨棄", () => {
  const original = buildOutlookFixture();
  original.weather.temperatureC.publishedAt = new Date(start - 89 * minute).toISOString();
  const boundary = reassessOutlook(original, start + minute);
  expect(boundary.data.weather.temperatureC.status).toBe("fresh");
  expect(boundary.nextCheckMs).toBe(1);
  const { data } = reassessOutlook(original, start + minute + 1);
  expect(data.weather.temperatureC.status).toBe("stale");
  expect(data.weather.humidityPercent.status).toBe("fresh");
  expect(data.status).toBe("partial");
  expect(data.weather.source.status).toBe("ok");
  expect(data.weather.source.issues.length).toBeGreaterThan(0);
  const score = scoreOutlook(toScoringInput(data), "general");
  expect(score.factors.some(item => item.id === "temperature")).toBe(false);
  expect(score.ignoredFactors.some(item => item.id === "temperature")).toBe(true);
  expect(original.weather.temperatureC.status).toBe("fresh");
  expect(original.generatedAt).toBe(new Date(start).toISOString());
});

test("過期警告不再顯示或評分，重新核實前仍保留另一生效警告", () => {
  const original = buildOutlookFixture();
  const warning = {
    family: "WRAIN", code: "WRAINB", name: "黑色暴雨警告", actionCode: "ISSUE",
    type: null, issueTime: null, updateTime: null, expireTime: new Date(start + 5000).toISOString(),
  };
  original.warnings.items = [
    warning,
    { ...warning, family: "WTS", code: "WTS", name: "雷暴警告", expireTime: null },
  ];
  expect(reassessOutlook(original, start).nextCheckMs).toBe(5001);
  const { data, warningExpired } = reassessOutlook(original, start + 5001);
  expect(warningExpired).toBe(true);
  expect(data.warnings.items.map(item => item.code)).toEqual(["WTS"]);
  expect(data.warnings.isSnapshotComplete).toBe(false);
  const score = scoreOutlook(toScoringInput(data), "general");
  expect(score.factors.map(f => f.id)).not.toContain("warning-WRAINB");
  expect(score.factors.map(f => f.id)).toContain("warning-WTS");
  const stale = reassessOutlook(original, start + FRESHNESS_THRESHOLDS_MS.warnings + 1).data;
  expect(stale.warnings.source.status).toBe("stale");
  expect(stale.warnings.items).toEqual([]);
  expect(toScoringInput(stale).warnings.status).toBe("stale");
});

test("重新計算剩餘預報時間，過時後不以未來時段參與評估", () => {
  const original = buildOutlookFixture();
  const { data } = reassessOutlook(original, start + 3 * minute);
  expect(data.rainfallNowcast.forecast.value?.remainingCoverageMinutes).toBe(112);
  const stale = reassessOutlook(original, start + 19 * minute + 1).data;
  expect(stale.rainfallNowcast.forecast.status).toBe("stale");
  expect(stale.sources.find(source => source.id === "rainfallNowcast")?.status).toBe("stale");
  expect(stale.status).toBe("partial");
  expect(stale.weather.rainfallMm.status).toBe("fresh");
  const ended = reassessOutlook(original, start + 25 * minute).data;
  expect(ended.rainfallNowcast.forecast.value?.remainingCoverageMinutes).toBe(90);
  expect(ended.rainfallNowcast.forecast.value?.peakRainPeriodIndex).toBe(1);
});

test("長時間沒有更新時，日夜、紫外線及各來源跟隨香港時間重算", () => {
  const original = buildOutlookFixture();
  const night = reassessOutlook(original, start + 6 * 60 * minute).data;
  expect(deriveWeatherScene(night, "day").period).toBe("night");
  expect(night.weather.uvIndex.status).toBe("notApplicable");
  expect(night.weather.source.status).toBe("stale");
  expect(night.aqhi.aqhi.status).toBe("stale");
  expect(night.forecast.description.status).toBe("fresh");
  const nextDay = reassessOutlook(night, start + 17 * 60 * minute).data;
  expect(nextDay.weather.uvIndex.status).toBe("missing");
  expect(nextDay.forecast.description.status).toBe("stale");
  expect(nextDay.status).toBe("error");
});
