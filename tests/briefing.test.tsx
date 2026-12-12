import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { Briefing } from "@/components/crossing/Briefing";
import { buildOutlookFixture } from "@/e2e/fixtures/outlook";
import type { OutlookPayload } from "@/lib/domain/outlook";
import { toScoringInput } from "@/lib/outlook/scoring-input";
import { scoreOutlook } from "@/lib/scoring/score";

function renderBriefing(data: OutlookPayload) {
  const result = scoreOutlook(toScoringInput(data), "general");
  return renderToStaticMarkup(
    <Briefing data={data} mode="general" result={result} retry={() => {}} />,
  );
}

test("全港詳情分開列出觀測、預報範圍及空氣風險的監測站", () => {
  const data = buildOutlookFixture("hong-kong");
  data.weather.rainfallMm.value = 1;
  data.weather.rainfallScope = { validDistricts: 16, wetDistricts: ["sha-tin"] };
  data.aqhi.aqhi.place = "全港一般監測站最高（屯門）";
  const prediction = data.rainfallNowcast.forecast.value!;
  prediction.periods[1].rainfallMm = 0.5;
  prediction.firstRainWindow = { firstPeriodIndex: 1, lastPeriodIndex: 1 };
  prediction.peakRainPeriodIndex = 1;
  prediction.rainfallScope = { validDistricts: 18, wetDistricts: ["wan-chai", "eastern"] };
  const html = renderBriefing(data);
  expect(html).toContain("過去一小時 · 各區最高 1 毫米");
  expect(html).toContain("1／16 區錄得雨量（沙田）");
  expect(html).toContain("部分地區缺資料");
  expect(html).toContain("2 區預計有雨");
  expect(html).toContain("2／18 區預計有雨（灣仔、東區）");
  expect(html).toContain("各段可能來自不同地區");
  expect(html).toContain("全港一般監測站最高（屯門）");
});

test("有雨圖示與零雨量預報並存時解釋訊號差異，圖示過時後不再備傘", () => {
  const data = buildOutlookFixture("central-and-western");
  const conflicting = renderBriefing(data);
  expect(conflicting).toContain("局部雨勢可能與格點預報不同");
  expect(conflicting).toContain("備傘");
  expect(conflicting).not.toContain("預計無雨");
  data.weather.conditionIcons.status = "stale";
  const cleared = renderBriefing(data);
  expect(cleared).toContain("預計無雨");
  expect(cleared).not.toContain("備傘");
});

test("暴雨警告優先於零雨量預報及普通裝備", () => {
  const data = buildOutlookFixture();
  data.warnings.items.push({
    family: "WRAIN", name: "黑色暴雨警告", code: "WRAINB", type: null, actionCode: "ISSUE",
    issueTime: null, updateTime: null, expireTime: null,
  });
  const html = renderBriefing(data);
  expect(html).toContain("留在安全室內");
  expect(html).toContain("請以最新警告為準");
  expect(html).not.toMatch(/預計無雨|帶傘|備傘|照常安排/);
});

test("微量預報保留讀數，過時預報不顯示地區或作無雨解讀", () => {
  const data = buildOutlookFixture("hong-kong");
  const forecast = data.rainfallNowcast.forecast;
  forecast.value!.periods[0].rainfallMm = 0.02;
  const html = renderBriefing(data);
  expect(html).toContain("未見明顯雨勢");
  expect(html).toContain("0.02 毫米");
  forecast.value!.rainfallScope = { validDistricts: 18, wetDistricts: ["wan-chai"] };
  forecast.status = "stale";
  const stale = renderBriefing(data);
  expect(stale).toContain("短時預報已過時");
  expect(stale).not.toMatch(/灣仔|0\.02 毫米|預計無雨/);
});
