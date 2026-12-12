import type { ActivityMode, Advice, ScoreFactor, Verdict } from "./types";

function factorAdvice(factor: ScoreFactor, mode: ActivityMode): Advice | null {
  const text = factor.recommendation;
  if (!text) return null;
  if (factor.id.startsWith("warning-")) {
    const label = factor.id === "warning-WTMW" ? "遠離岸邊" : factor.cap === 1 ? "安全暫避" : "查警告";
    return { kind: "warning", label, text };
  }
  switch (factor.id) {
    case "temperature": return { kind: "heat", label: "補水", text };
    case "heat-humidity": return { kind: "heat", label: "避暑補水", text };
    case "cold": return { kind: "cold", label: "添衣保暖", text };
    case "humidity": return mode === "laundry" ? { kind: "dry", label: "通風晾衣", text }
      : { kind: "rest", label: "多休息", text };
    case "drying": return { kind: "dry", label: "預留時間", text };
    case "aqhi": return { kind: "air", label: factor.label, text };
    case "uv": return { kind: "uv", label: factor.label, text };
    case "incomplete-evidence": return { kind: "check", label: "稍後再查", text };
    default: return null;
  }
}

export function selectAdvice(
  factors: ScoreFactor[], rain: Advice | null, mode: ActivityMode, verdict: Verdict,
): Advice[] {
  const urgent = factors.find(f => f.id === "warning-WTMW") ?? factors.find(f => f.cap === 1);
  if (urgent) return [factorAdvice(urgent, mode)!];

  const actions: Advice[] = [];
  function add(action: Advice | null) {
    if (action && !actions.some(a => a.text === action.text || (a.kind === action.kind && a.kind !== "warning" && a.kind !== "dry"))) {
      actions.push(action);
    }
  }
  for (const factor of factors) {
    if (factor.id.startsWith("warning-")) add(factorAdvice(factor, mode));
  }
  if (verdict === "avoid") {
    if (!actions.length) {
      const label = { general: "延後出發", exercise: "室內運動", laundry: "室內晾" }[mode];
      add({ kind: "delay", label, text: `${factors[0].label}，建議${label}。` });
    }
    return actions.slice(0, 3);
  }
  if (!factors.some(f => f.id.startsWith("warning-WRAIN"))) add(rain);
  for (const factor of factors) {
    if (!factor.id.startsWith("warning-")) add(factorAdvice(factor, mode));
  }
  if (!actions.length) {
    add({ kind: "routine", label: "照常安排", text: "可按原定計劃安排，仍請留意短時間天氣變化。" });
  }
  return actions.slice(0, 3);
}
