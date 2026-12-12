"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { OutlookPayload } from "@/lib/domain/outlook";
import { DISTRICTS, HONG_KONG_WIDE, type LocationId } from "@/lib/location/districts";
import { requestDistrictFromGeolocation } from "@/lib/location/geolocation";
import { fetchOutlookRoute } from "@/lib/outlook/browser-client";
import { latestPublishedAt, timestampValue } from "@/lib/outlook/publication-time";
import { toScoringInput } from "@/lib/outlook/scoring-input";
import { scoreOutlook } from "@/lib/scoring/score";
import type { ActivityMode } from "@/lib/scoring/types";
import { formatHktDateTime } from "@/lib/presentation/format";
import { deriveWeatherScene } from "@/lib/weather-scene/derive-weather-scene";
import type { WeatherPeriod } from "@/lib/weather-scene/types";
import { Briefing, activity, decision } from "./Briefing";
import { Lamp, packingList, SymbolIcon } from "./Symbol";
import { Waterfront } from "./Waterfront";

const places = [HONG_KONG_WIDE, ...DISTRICTS];
const modes: ActivityMode[] = ["general", "exercise", "laundry"];
export const LAST_PUBLIC_UPDATE_STORAGE_KEY = "pwa-last-public-update:v1";
const motionKey = "weather-scene-motion:v1";
type State = "loading" | "offline" | "unavailable" | OutlookPayload;

function saved(key: string) {
  try { return window.localStorage.getItem(key); } catch { return null; }
}

function remember(key: string, value: string) {
  try { window.localStorage.setItem(key, value); } catch { /* Private browsing. */ }
}

function useOutlook() {
  const [state, setState] = useState<State>("loading");
  const [location, setLocation] = useState<LocationId>(HONG_KONG_WIDE.id);
  const [manual, setManual] = useState(false);
  const [denied, setDenied] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [lastTime, setLastTime] = useState<string | null>(null);
  const locating = useRef<ReturnType<typeof requestDistrictFromGeolocation> | null>(null);

  function choose(id: LocationId) {
    setManual(true);
    setLocation(id);
    setState("loading");
    setAttempt(n => n + 1);
  }

  useEffect(() => {
    if (manual) return;
    let active = true;
    locating.current ??= requestDistrictFromGeolocation();
    void locating.current.then(position => {
      if (!active) return;
      if (position.status !== "success") {
        setDenied(true);
        return;
      }
      setState("loading");
      setLocation(position.district.id as LocationId);
    });
    return () => { active = false; };
  }, [manual]);

  useEffect(() => {
    let controller: AbortController;
    const fail = (status: "offline" | "unavailable") => {
      const time = saved(LAST_PUBLIC_UPDATE_STORAGE_KEY);
      if (timestampValue(time) !== null) setLastTime(time);
      setState(status);
    };
    const offline = () => {
      controller.abort();
      fail("offline");
    };
    const load = () => {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      void Promise.resolve().then(async () => {
        if (signal.aborted) return;
        setState("loading");
        const response = await fetchOutlookRoute(location, { signal });
        if (signal.aborted) return;
        if (!response.ok || response.payload.status === "error") {
          fail(navigator.onLine ? "unavailable" : "offline");
          return;
        }
        const time = latestPublishedAt(response.payload);
        if (time) {
          setLastTime(time);
          remember(LAST_PUBLIC_UPDATE_STORAGE_KEY, time);
        }
        setState(response.payload);
      });
    };
    load();
    window.addEventListener("offline", offline);
    window.addEventListener("online", load);
    return () => {
      controller.abort();
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", load);
    };
  }, [location, attempt]);

  return { state, location, choose, denied: denied && !manual, lastTime, retry: () => setAttempt(n => n + 1) };
}

// Mounted only after the browser has received its first outlook.
function DeviceClock() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let timer: number;
    function sync() {
      window.clearTimeout(timer);
      const current = new Date();
      setNow(current);
      timer = window.setTimeout(sync, 60000 - current.getTime() % 60000);
    }
    sync();
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("pageshow", sync);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("pageshow", sync);
    };
  }, []);

  const hours = String(now.getHours()).padStart(2, "0");
  const minutes = String(now.getMinutes()).padStart(2, "0");
  return <time dateTime={now.toISOString()}>{hours}:{minutes}</time>;
}

export default function Crossing({ period }: { period: WeatherPeriod }) {
  const { state, location, choose, denied, lastTime, retry } = useOutlook();
  const [mode, setMode] = useState<ActivityMode>("general");
  const [moving, setMoving] = useState(true);
  const picker = useRef<HTMLDialogElement>(null);
  const briefing = useRef<HTMLDialogElement>(null);
  const data = typeof state === "string" ? null : state;
  const result = useMemo(() => data && scoreOutlook(toScoringInput(data), mode), [data, mode]);
  const scene = useMemo(() => deriveWeatherScene(data, period), [data, period]);
  const place = places.find(p => p.id === location) ?? HONG_KONG_WIDE;
  const temp = data?.weather.temperatureC;
  const failed = state === "offline" || state === "unavailable";
  function show() {
    const dialog = briefing.current;
    if (!dialog) return;
    dialog.querySelectorAll("details[open]").forEach(section => section.removeAttribute("open"));
    dialog.showModal();
    dialog.scrollTop = 0;
  }

  const marks = result ? packingList(result, mode) : [];
  const warning = data?.warnings;
  const unavailable = warning && (warning.source.status !== "ok" || !warning.isSnapshotComplete);
  const active = warning?.items.filter(item => item.actionCode !== "CANCEL") ?? [];
  const partial = data?.status === "partial" && (data.sources.some(source => source.status !== "ok" || (source.id !== "rainfallNowcast" && source.issues.length)) || result?.isLimited);
  const icon = scene.scene === "clear" && scene.period === "night" ? "moon" :
    scene.scene === "clear" || scene.scene === "hot" ? "sun" :
    scene.scene === "storm" ? "storm" : scene.scene === "rain" ? "rain" : "cloud";

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setMoving(!media.matches && saved(motionKey) !== "off");
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (!data) briefing.current?.close();
  }, [data]);

  function toggle() {
    const next = !moving;
    remember(motionKey, next ? "on" : "off");
    setMoving(next);
  }

  return <main className="crossing" data-outlook-state={typeof state === "string" ? state : "ready"}
    data-scene={scene.scene} data-period={scene.period} data-verdict={result?.verdict}>
    <Waterfront scene={scene} motion={moving}/>
    <header className="rail">
      <button className="glass place" onClick={() => picker.current?.showModal()} aria-haspopup="dialog">
        <SymbolIcon name="place"/><span className="location-name">{place.nameTc}</span><SymbolIcon name="down"/>
      </button>
      <button className="glass motion" onClick={toggle} aria-label="動態背景" aria-pressed={moving}>
        <SymbolIcon name={moving ? "pause" : "play"}/>
      </button>
      {data && <button className="glass" onClick={show} aria-haspopup="dialog" aria-label="數據與來源"><SymbolIcon name="information"/></button>}
    </header>

    <section className="stage" aria-live="polite" aria-busy={state === "loading"}>
      {state === "loading" ? <div className="waiting" role="status"><span className="visually-hidden">正在核對觀測</span>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- Full reload works even when hydration fails. */}
        <a href="/">重新開啟</a></div> : null}
      {failed && <div className="glass failure" role="alert">
        <h1>{state === "offline" ? "連線中斷" : "未能取得觀測"}</h1>
        {lastTime && <p>上次發布 {formatHktDateTime(lastTime)}</p>}
        <button onClick={retry} aria-label="重新嘗試"><SymbolIcon name="refresh"/></button>
        <a href="https://www.hko.gov.hk/tc/index.html">香港天文台 ↗</a>
      </div>}
      {data && result && <>
        <h1 className="visually-hidden">{activity[mode]} · {decision(mode, result)}</h1>
        <button className="signal" onClick={show} aria-label={decision(mode, result) + "，查看原因"} aria-haspopup="dialog">
          <Lamp mode={mode} verdict={result.verdict}/>
        </button>
        <button className="conditions" onClick={show} aria-label="即時觀測與目前時間">
          {scene.scene !== "neutral" && <SymbolIcon name={icon}/>}
          {temp?.status === "fresh" && temp.value !== null && <strong>{temp.value}°</strong>}
          <DeviceClock/>
        </button>
        {!!(active.length || unavailable || partial) &&
          <button className="notice" onClick={show}>
            <SymbolIcon name="caution"/>
            {[...active.map(item => item.name), unavailable && "警告未核實",
              partial && !unavailable && (data.rainfallNowcast.forecast.status !== "fresh" ? "雨勢預測不完整" : "觀測不完整")].filter(Boolean).join(" · ")}
          </button>}
      </>}
    </section>

    <nav className="deck" aria-label="出門安排">
      {marks.length > 0 && <button className="kit glass" onClick={show} aria-label={"出門提示：" + result?.recommendations.join(" ")}>
        {marks.map(mark => <SymbolIcon key={mark} name={mark}/>)}
      </button>}
      <div className="modes glass" role="group" aria-label="活動">
        {modes.map(id => <button key={id} aria-label={activity[id]} aria-pressed={mode === id}
          onClick={() => setMode(id)}><SymbolIcon name={id}/></button>)}
      </div>
    </nav>

    <dialog ref={picker} className="sheet" aria-label="選區" onClick={e => { if (e.target === e.currentTarget) picker.current?.close(); }}>
      <div>
        <button className="dismiss" aria-label="關閉" onClick={() => picker.current?.close()}><SymbolIcon name="close"/></button>
        <h2>你在哪裏？</h2>
        {denied && <p>無法定位，可自行選區。</p>}
        <div className="places">{places.map(p =>
          <button key={p.id} aria-pressed={location === p.id} onClick={() => {
            picker.current?.close();
            choose(p.id);
          }}>{p.nameTc}</button>)}</div>
      </div>
    </dialog>
    <dialog ref={briefing} className="sheet brief" aria-label="出門依據" onClick={e => { if (e.target === e.currentTarget) briefing.current?.close(); }}>
      <div>
        <button className="dismiss" aria-label="關閉" onClick={() => briefing.current?.close()}><SymbolIcon name="close"/></button>
        {data && result && <Briefing data={data} result={result} mode={mode} retry={retry}/>}
      </div>
    </dialog>
  </main>;
}
