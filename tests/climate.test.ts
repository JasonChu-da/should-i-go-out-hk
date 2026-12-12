import { describe, expect, it } from "vitest";
import { scoreOutlook } from "@/lib/scoring/score";
import type { Evidence, ScoringInput } from "@/lib/scoring/types";

const noon = "2026-12-13T04:00:00.000Z";
const fresh = <T>(value: T): Evidence<T> => ({ status: "fresh", value, publishedAt: noon });
const warnings = (...codes: string[]) =>
  fresh(codes.map(code => ({ code, family: code, name: code })));

function weather(patch: Partial<ScoringInput> = {}): ScoringInput {
  return {
    generatedAt: noon,
    location: { id: "wan-chai", label: "灣仔" },
    temperatureC: fresh(25),
    humidityPercent: fresh(60),
    rainfallMm: fresh(0),
    rainfallNowcast: { status: "missing" },
    forecastDescription: fresh("天晴。"),
    uvIndex: fresh(2),
    aqhi: fresh({ value: 2, display: "2" }),
    warnings: warnings(),
    warningsConfirmed: true,
    ...patch,
  };
}

describe("weather comfort and drying conditions", () => {
  it.each([
    [20, 10, false], [19.9, 10, true], [16, 10, true],
    [15.9, 9, true], [13, 9, true], [12.9, 8, true],
    [10, 8, true], [9.9, 7, true],
  ] as const)("separates clothing advice from deductions at %s°C", (celsius, score, advised) => {
    for (const mode of ["general", "exercise"] as const) {
      const result = scoreOutlook(weather({ temperatureC: fresh(celsius) }), mode);
      expect(result.score).toBe(score);
      expect(result.factors.some(f => f.id === "cold" && f.recommendation)).toBe(advised);
    }
  });

  it.each(["general", "exercise"] as const)("groups heat and humidity without double counting WHOT in %s", mode => {
    const input = weather({ temperatureC: fresh(33), humidityPercent: fresh(85), warnings: warnings("WHOT") });
    const result = scoreOutlook(input, mode);
    expect(result.score).toBe(mode === "general" ? 6 : 2);
    expect(result.factors.find(f => f.id === "warning-WHOT")?.penalty).toBe(0);
    expect(result.factors.find(f => f.id === "heat-humidity")?.detail).toContain("85%");
    const scores = [25, 28, 30, 33, 35].map(t =>
      scoreOutlook({ ...input, temperatureC: fresh(t), humidityPercent: fresh(95) }, mode).score,
    );
    expect(scores).toEqual([...scores].sort((a, b) => Number(b) - Number(a)));
  });

  it("uses the strongest cold or frost signal once, regardless of warning order", () => {
    for (const codes of [["WCOLD", "WFROST"], ["WFROST", "WCOLD"]]) {
      const input = weather({ temperatureC: fresh(11), warnings: warnings(...codes) });
      const result = scoreOutlook(input, "general");
      expect(result.score).toBe(7);
      expect(result.factors.filter(f => f.id.startsWith("warning-"))).toHaveLength(2);
    }
  });

  it("combines signals of the same hazard but keeps independent safety factors", () => {
    const input = weather({ warnings: warnings("WMSGNL", "TC3", "WTS") });
    expect(scoreOutlook(input, "general").score).toBe(2);
    const rain = weather({ rainfallMm: fresh(1), warnings: warnings("WRAINR") });
    expect(scoreOutlook(rain, "general").score).toBe(3);
    expect(scoreOutlook({ ...rain, warnings: warnings("WRAINB") }, "general").score).toBeLessThanOrEqual(1);
  });

  it("uses Hong Kong night and cool temperatures for drying, without double counting either", () => {
    const night = "2026-12-13T14:00:00.000Z";
    const cool = fresh(12);
    expect(scoreOutlook(weather({ temperatureC: cool }), "laundry").score).toBe(9);
    const atNight = scoreOutlook(weather({ generatedAt: night }), "laundry");
    expect(atNight.score).toBe(9);
    expect(atNight.factors.find(f => f.id === "drying")?.detail).toContain("夜");
    const damp = weather({ generatedAt: night, temperatureC: cool, humidityPercent: fresh(91) });
    expect(scoreOutlook(damp, "laundry").score).toBe(6);
    expect(scoreOutlook(damp, "general").score).toBe(8);
  });

  it("does not use stale temperature for a low temperature or drying factor", () => {
    const input = weather({ temperatureC: { status: "stale" } });
    for (const mode of ["general", "exercise", "laundry"] as const) {
      const result = scoreOutlook(input, mode);
      expect(result.factors.some(f => ["cold", "drying"].includes(f.id))).toBe(false);
      expect(result.ignoredFactors.some(f => f.id === "temperature")).toBe(true);
    }
  });
});

describe("graded exposure advice", () => {
  it("leads with severe heat, ahead of moderate air pollution, unless there is a warning", () => {
    const input = weather({
      temperatureC: fresh(35),
      humidityPercent: fresh(91),
      aqhi: fresh({ value: 4, display: "4" }),
    });
    const result = scoreOutlook(input, "exercise");
    expect(result.factors[0].id).toBe("heat-humidity");
    expect(result.summary).toContain("35°C");
    expect(scoreOutlook({ ...input, warnings: warnings("WRAINB") }, "exercise").factors[0].id)
      .toBe("warning-WRAINB");
  });

  it("gives sun protection advice before the first general UV deduction", () => {
    const moderate = scoreOutlook(weather({ uvIndex: fresh(3) }), "general");
    expect(moderate.score).toBe(10);
    expect(moderate.factors.find(f => f.id === "uv")?.recommendation).toContain("防曬");
    const severe = scoreOutlook(weather({ uvIndex: fresh(11) }), "general");
    expect(severe.factors.find(f => f.id === "uv")?.recommendation).toContain("避免");
  });

  it("escalates AQHI advice with risk without restricting everyone at moderate levels", () => {
    const advice = [4, 7, 8, 11].map(value => {
      const input = weather({ aqhi: fresh({ value, display: value === 11 ? "10+" : String(value) }) });
      expect(scoreOutlook(input, "laundry").factors.some(f => f.id === "aqhi")).toBe(false);
      return scoreOutlook(input, "exercise").factors.find(f => f.id === "aqhi")?.recommendation;
    });
    expect(advice[0]).toContain("不適");
    expect(advice[1]).toContain("長者");
    expect(advice[2]).toContain("減少");
    expect(advice[3]).toContain("避免");
  });
});
