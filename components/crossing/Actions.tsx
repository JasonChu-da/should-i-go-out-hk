import { useState } from "react";
import type { ActivityMode, ScoringResult } from "@/lib/scoring/types";
import { SymbolIcon, type Mark } from "./Symbol";

const illustrations = {
  lungs: <>
    <path d="M36 11v21L21 46m15-14 15 14" fill="none" stroke="#87cace" strokeWidth="6" strokeLinecap="round"/>
    <path fill="#de755e" d="M31 24C30 10 9 31 7 51c-1 14 11 9 20 5 4-2 4-5 4-9ZM41 24c1-14 22 7 24 27 1 14-11 9-20 5-4-2-4-5-4-9Z"/>
    <path fill="#ffac86" d="M28 20C16 21 5 47 8 54q18 0 20-34M44 20q4 30 20 34c3-7-8-33-20-34"/>
    <path d="m31 34-10 9m4-3-1 7m17-13 10 9m-4-3 1 7" fill="none" stroke="#fff4de" strokeLinecap="round" strokeWidth="3"/>
  </>,
  bottle: <g transform="rotate(13 36 36)">
    <rect x="26" y="6" width="20" height="10" rx="3" fill="#166487"/>
    <path fill="#abebf2" stroke="#54aec9" strokeWidth="2" d="M28 16h16v5l7 9v28q0 6-6 6H27q-6 0-6-6V30l7-9Z"/>
    <path fill="#238dc1" d="M22 37q6-5 14-1t14-1v22q0 6-6 6H28q-6 0-6-6Z"/>
    <path fill="#50cfdd" d="M22 41q5 4 16 0t12 5v10q0 6-6 6H28q-6 0-6-6Z"/>
    <path d="M32 11h7M31 24l-5 7v21" stroke="white" fill="none" strokeWidth="3" strokeLinecap="round" opacity=".76"/>
  </g>,
  shade: <>
    <circle cx="44" cy="28" r="19" fill="#ffbb3e"/>
    <path d="M40 16q-8 3-8 11" stroke="#ffe59a" strokeWidth="4" fill="none" strokeLinecap="round"/>
    <g transform="rotate(-9 36 42)">
      <path d="M8 39h56M30 45q6-6 12 0" fill="none" stroke="#9eddeb" strokeWidth="5" strokeLinecap="round"/>
      <path d="M8 39h24v7c0 17-24 17-24 0zM40 39h24v7c0 17-24 17-24 0z" fill="#163952" stroke="#9eddeb" strokeWidth="3"/>
      <path d="m20 42-7 8m13-8-6 7m32-7-7 8m13-8-6 7" stroke="#8dccdd" strokeWidth="2.5"/>
    </g>
  </>,
  rain: <g transform="rotate(15 36 36)">
    <path d="M36 10v46a7 7 0 0 0 14 0" stroke="#afeef8" strokeWidth="4" strokeLinecap="round" fill="none"/>
    <path d="M5 40a31 26 0 0 1 62 0q-7-6-15 0-16-6-32 0-8-6-15 0" fill="#188bbc"/>
    <path d="M20 40q2-23 16-26 14 3 16 26-16-6-32 0" fill="#65d8ea"/>
  </g>,
};

type Art = keyof typeof illustrations | Mark;

function cue(id: string | undefined, mode: ActivityMode): [Art, string] {
  switch (id) {
    case "aqhi": return ["lungs", "減少劇烈活動"];
    case "temperature": return ["bottle", "補水"];
    case "uv": return ["shade", "防曬"];
    case "rain-risk": return mode === "laundry" ? ["home", "室內晾"] : ["rain", "帶傘"];
    case "heat-humidity": return ["clock", "避暑休息"];
    case "humidity": return mode === "laundry" ? ["air", "通風晾衣"] : ["clock", "多休息"];
    case "incomplete-evidence": return ["refresh", "稍後再查"];
    case undefined: return [mode, "照常安排"];
    default: return ["caution", "查警告"];
  }
}

export function Actions({ mode, result }: { mode: ActivityMode; result: ScoringResult }) {
  const [selected, select] = useState<string | null>(() =>
    result.factors.find(f => f.id.startsWith("warning-"))?.recommendation ?? null);
  const expanded = result.recommendations.includes(selected ?? "") ? selected : null;
  return <>
    <div className="actions">
      {result.recommendations.map(text => {
        const factor = result.factors.find(f => f.recommendation === text);
        const [art, label] = cue(result.verdict === "unavailable" ? "incomplete-evidence" : factor?.id, mode);
        return <button key={text} className="action" aria-expanded={text === expanded}
          onClick={() => select(text === expanded ? null : text)}>
          {art in illustrations
            ? <svg viewBox="0 0 72 72" aria-hidden="true">{illustrations[art as keyof typeof illustrations]}</svg>
            : <SymbolIcon name={art as Mark}/>}
          {label}
        </button>;
      })}
    </div>
    {expanded && <p className="advice" role="status">{expanded}</p>}
  </>;
}
