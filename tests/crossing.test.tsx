import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { decision } from "@/components/crossing/Briefing";
import { Lamp, packingList } from "@/components/crossing/Symbol";
import { buildOutlookFixture } from "../e2e/fixtures/outlook";
import { toScoringInput } from "@/lib/outlook/scoring-input";
import { scoreOutlook } from "@/lib/scoring/score";

const input = toScoringInput(buildOutlookFixture("hong-kong"));
const result = scoreOutlook(input, "general");

test("同一觀測對應空氣、補水和遮陽圖示", () => {
  expect(result.verdict).toBe("prepare");
  expect(packingList(result, "general")).toEqual(["lungs", "bottle", "shade"]);
});

test("應暫緩或資料不足時不顯示出門裝備", () => {
  const stop = { ...result, verdict: "avoid" } as const;
  const unknown = { ...result, score: null, verdict: "unavailable" } as const;
  expect(packingList(stop, "exercise")).toEqual(["home"]);
  expect(decision("exercise", stop)).toBe("改在室內");
  expect(packingList(unknown, "general")).toEqual(["refresh"]);
  expect(decision("general", unknown)).toBe("暫難判斷");
});

test("綠燈圖形跟隨活動，四種判斷不靠顏色區分", () => {
  const lamps = (["general", "exercise", "laundry"] as const).map(mode =>
    renderToStaticMarkup(<Lamp mode={mode} verdict="suitable" />));
  for (const verdict of ["prepare", "avoid", "unavailable"] as const) {
    lamps.push(renderToStaticMarkup(<Lamp mode="general" verdict={verdict} />));
  }
  expect(new Set(lamps).size).toBe(6);
});
