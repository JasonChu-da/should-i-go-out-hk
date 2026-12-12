import type { ActivityMode, Advice, ScoringResult } from "@/lib/scoring/types";

const paths = {
  slippery: <path d="M3 12 7 4l5 2-1 5 8 3q3 1 2 4H3Zm0 10 4-1 4 1 5-1 5 1M5 15h12"/>,
  coat: <path d="m9 3-5 3-3 11 4 1 2-7v10h10V11l2 7 4-1-3-11-5-3-3 5ZM12 8v13"/>,

  drop: <path d="M12 2C9 7 5 11 5 15a7 7 0 0 0 14 0c0-4-4-8-7-13ZM9 15q0 2 2 3"/>,
  place: <><path d="M12 22C9 19 4.5 14 4.5 9a7.5 7.5 0 1 1 15 0c0 5-4.5 10-7.5 13Z"/><circle cx="12" cy="9" r="2.6"/></>,
  down: <path d="m6 9 6 6 6-6"/>,
  close: <path d="m5 5 14 14M19 5 5 19"/>,
  information: <><circle cx="12" cy="12" r="9"/><path d="M11 11h1v6m-1 0h2M12 7v.4"/></>,
  pause: <path d="M8 5v14m8-14v14" strokeWidth="3"/>,
  play: <path d="M7 4v16l13-8Z"/>,
  refresh: <path d="M20 10a8.5 8.5 0 1 0-1.4 7M20 4v6h-6"/>,
  general: <><circle cx="14" cy="4" r="1.7"/><path d="m4 13 4-4 5-1 3 4 4 1M13 8l-2 6 5 3 1 5m-6-8-3 6-4 1"/></>,
  exercise: <><circle cx="5" cy="16" r="4"/><circle cx="19" cy="16" r="4"/><path d="M5 16 9 8h7l3 8M9 8l4 8 3-8-1-3h-3M5 16h8M6 6h4"/></>,
  laundry: <path d="M8 3q4 6 8 0l6 4-3 5-3-2v11H8V10l-3 2-3-5Z"/>,
  rain: <path d="M2 12a10 9 0 0 1 20 0q-2.5-3-5 0-2.5-3-5 0-2.5-3-5 0-2.5-3-5 0Zm10 0v7a2.5 2.5 0 0 0 5 0M12 2V1"/>,
  bottle: <path d="M9 2h6v4l2.5 4v10q0 2-2 2h-7q-2 0-2-2V10L9 6ZM9 6h6M7 12h10M7 17h10"/>,
  shade: <path d="M2 11h6q2 0 2 2c0 7-8 7-8 0Zm12 2q0-2 2-2h6v2c0 7-8 7-8 0Zm-4 0q2-2 4 0M2 11l3-6h2m15 6-3-6h-2"/>,
  air: <path d="M2 8h10a3 3 0 1 0-3-3M2 12h17a3 3 0 1 0-3-3M4 16h9a3 3 0 1 1-3 3"/>,
  sun: <><circle cx="12" cy="12" r="5"/><path d="M12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2"/></>,
  moon: <path d="M19 16A9 9 0 0 1 8 4a9 9 0 1 0 11 12Z"/>,
  cloud: <path d="M7 19a5 5 0 0 1-1-10 6.5 6.5 0 0 1 12.7 1A4.5 4.5 0 0 1 18 19Z"/>,
  storm: <path d="m14 2-11 12h8l-1 8 11-13h-8Z"/>,
  caution: <path d="M12 2 1 21h22ZM12 9v5m0 3v.2"/>,
  lungs: <path d="M12 2v8m-5 4 5-4 5 4M9 7C5 5 1 16 2 20q1 3 7-1V7Zm6 0c4-2 8 9 7 13q-1 3-7-1V7Z"/>,
  home: <path d="m2 11 10-9 10 9M5 9v12h5v-7h4v7h5V9"/>,
  clock: <><circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/></>,
};

export type Mark = keyof typeof paths;

export function SymbolIcon({ name }: { name: Mark }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

const marks: Record<Exclude<Advice["kind"], "routine">, Mark> = {
  warning: "caution", delay: "home", check: "refresh", umbrella: "rain",
  slippery: "slippery", shorten: "clock", dry: "air", heat: "bottle",
  cold: "coat", rest: "clock", air: "lungs", uv: "shade",
};

export function actionMark(kind: Advice["kind"], mode: ActivityMode): Mark {
  return kind === "routine" ? mode : marks[kind];
}

export function packingList(result: ScoringResult, mode: ActivityMode): Mark[] {
  if (result.verdict === "unavailable") return ["refresh"];
  if (result.verdict === "avoid") return [result.actions[0]?.kind === "warning" ? "caution" : "home"];
  return [...new Set(result.actions.filter(a => a.kind !== "routine").map(a => actionMark(a.kind, mode)))];
}

export function Lamp({ verdict, mode }: { mode: ActivityMode; verdict: ScoringResult["verdict"] }) {
  return (
    <svg className="lamp" viewBox="0 0 120 120" fill="currentColor" aria-hidden="true">
      <defs>
        <pattern id="led" width="4" height="4" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1.76" fill="white"/>
        </pattern>
        <mask id="mesh"><path fill="url(#led)" d="M0 0h120v120H0z"/></mask>
      </defs>
      <g mask="url(#mesh)">
        {verdict === "suitable" && mode !== "general" && <g transform="scale(5)" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{paths[mode]}</g>}
        {verdict === "suitable" && mode === "general" && <>
          <circle cx="68" cy="19" r="12"/>
          <path fill="none" stroke="currentColor" strokeWidth="12" strokeLinecap="round" strokeLinejoin="round"
            d="m24 60 14-17 26-5 14 16 17 4M62 40 53 67l21 13 8 24M53 67 40 94l-17 8"/>
        </>}
        {verdict === "prepare" && <>
          <path d="M54 14q6-9 12 0l46 79q5 10-7 10H15q-12 0-7-10Z"
            fill="none" stroke="currentColor" strokeWidth="8" strokeLinejoin="round"/>
          <path d="M53 41h14l-2 31H55z"/><circle cx="60" cy="85" r="6"/>
        </>}
        {verdict === "avoid" && <path d="M33 63V23a6 6 0 0 1 12 0v29h4V12a6 6 0 0 1 12 0v40h4V18a6 6 0 0 1 12 0v37h4V32a6 6 0 0 1 12 0v42q0 24-14 34H46L15 67q-6-11 6-11Z"/>}
        {verdict === "unavailable" && <>
          <path d="M35 40a25 25 0 1 1 38 21Q60 68 60 78" fill="none" stroke="currentColor" strokeWidth="13"/>
          <circle cx="60" cy="96" r="8"/>
        </>}
      </g>
    </svg>
  );
}
