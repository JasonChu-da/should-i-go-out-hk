import { RAINFALL_NOWCAST_SIGNAL_MM, type OutlookPayload, type NormalizedMetric, type RainfallScope } from "@/lib/domain/outlook";
import { DISTRICTS, getDistrictById } from "@/lib/location/districts";
import type { ActivityMode, ScoringResult } from "@/lib/scoring/types";
import { formatHktDateTime, formatHktTime, translateAqhiRisk, uvRisk } from "@/lib/presentation/format";
import { Actions } from "./Actions";
import { SymbolIcon } from "./Symbol";

export const activity = { general: "外出", exercise: "跑步或騎車", laundry: "晾衣" };
const answer = {
  general: ["可以出發", "備妥再走", "暫緩外出"],
  exercise: ["可以動身", "量力而行", "改在室內"],
  laundry: ["可以晾衣", "留意變化", "改在室內晾"],
};

export function decision(mode: ActivityMode, result: ScoringResult) {
  const { verdict } = result;
  if (verdict === "unavailable") return "暫難判斷";
  if (result.factors.some(f => f.id === "warning-WTMW")) return "遠離岸邊";
  if (verdict === "suitable" && !result.rainForecastAvailable) {
    return mode === "laundry" ? "先查雨勢" : "目前適合";
  }
  return answer[mode][verdict === "suitable" ? 0 : verdict === "prepare" ? 1 : 2];
}

function reading<T>(metric: NormalizedMetric<T>, value: string) {
  if (metric.status === "notApplicable") return "不適用";
  if (metric.status === "stale") return "已過時";
  return metric.status === "fresh" && metric.value !== null ? value : "缺資料";
}

function rainCoverage(scope: RainfallScope, forecast: boolean) {
  const { wetDistricts, validDistricts } = scope;
  const places = wetDistricts.slice(0, 3).map(id => getDistrictById(id)?.nameTc).join("、");
  return <p>
    {forecast ? "預報期間" : "過去一小時"}有 {wetDistricts.length}／{validDistricts} 區{forecast ? "預計有雨" : "錄得雨量"}
    {places && `（${places}${wetDistricts.length > 3 ? "等" : ""}）`}。
    {validDistricts < DISTRICTS.length && "部分地區缺資料，只計有讀數的地區。"}
  </p>;
}

export function Briefing({ data, result, mode, retry }: {
  data: OutlookPayload; result: ScoringResult; mode: ActivityMode; retry: () => void;
}) {
  const { weather, rainfallNowcast, aqhi, forecast, warnings } = data;
  const next = rainfallNowcast.forecast;
  const prediction = next.status === "fresh" ? next.value : null;
  const periods = prediction?.periods.filter(p => Date.parse(p.periodEndAt) > Date.parse(data.generatedAt)) ?? [];
  const peak = Math.max(0, ...periods.map(p => p.rainfallMm));
  const rainWindow = prediction?.firstRainWindow;
  const expectedRain = peak >= RAINFALL_NOWCAST_SIGNAL_MM;
  const scope = prediction?.rainfallScope;
  const observed = weather.rainfallMm;
  const observedLabel = "過去一小時 · " + reading(observed,
    (data.location.localized ? "" : "各區最高 ") + observed.value + " 毫米");
  const observedScope = observed.status === "fresh" && weather.rainfallScope
    ? rainCoverage(weather.rainfallScope, false) : null;
  const signals = [
    ["氣溫", reading(weather.temperatureC, weather.temperatureC.value + "°")],
    ["濕度", reading(weather.humidityPercent, weather.humidityPercent.value + "%")],
    ["紫外線", reading(weather.uvIndex, String(weather.uvIndex.value)), weather.uvIndex.status === "fresh" && weather.uvIndex.value !== null ? uvRisk(weather.uvIndex.value) : null],
    ["空氣風險", reading(aqhi.aqhi, aqhi.aqhi.value?.display ?? ""), aqhi.aqhi.status === "fresh" && aqhi.aqhi.value ? translateAqhiRisk(aqhi.healthRisk) : null],
  ];

  return <>
    <header className="answer">
      <div>
        <span>{data.location.label} · {activity[mode]}</span>
        <h2>{decision(mode, result)}</h2>
      </div>
      {result.score !== null && <strong role="progressbar" aria-label="外出分數" aria-valuenow={result.score} aria-valuemin={0} aria-valuemax={10}>{result.score}<small> / 10</small></strong>}
    </header>
    {warnings.items.filter(item => item.actionCode !== "CANCEL").map(item => <p key={item.code} className="hazard">{item.name} {item.type !== item.name && item.type} {item.updateTime && formatHktTime(item.updateTime)}</p>)}
    {warnings.source.status !== "ok" || !warnings.isSnapshotComplete ? <p className="hazard">未能核實全部警告，請查閱天文台。</p> : null}
    <Actions key={mode + (result.actions.find(a => a.kind === "warning")?.text ?? "")} mode={mode} result={result}/>
    <dl className="readings">
      {signals.map(([name, value, risk]) => <div key={name}>
        <dt>{name}</dt>
        <dd>{value}{risk && <small>{risk}</small>}</dd>
      </div>)}
    </dl>
    <section className="rainfall" aria-label="雨量">
      {prediction && periods.length ? <>
        <div className="rain-title">
          <SymbolIcon name={expectedRain ? "rain" : "drop"}/>
          <h3>{expectedRain
            ? data.location.localized ? "預計有雨" : scope ? `${scope.wetDistricts.length} 區預計有雨` : "部分地區有雨"
            : result.rainNotice ? "格點未見雨勢" : peak > 0 ? "未見明顯雨勢" : "預計無雨"}</h3>
          <span>{peak > 0 ? "毫米／半小時" : "至 " + formatHktTime(prediction.coverageEndAt)}</span>
        </div>
        <ol className="timeline" aria-label="每半小時預測雨量">
          {periods.map(p => <li key={p.periodEndAt}>
            <span className="visually-hidden">{formatHktTime(p.periodStartAt)} 至 {formatHktTime(p.periodEndAt)} {p.isPartiallyElapsed && "進行中"} {p.rainfallMm} 毫米</span>
            {p.rainfallMm > 0 && <b aria-hidden="true">{p.rainfallMm}</b>}
            <i aria-hidden="true" style={{height: peak ? 36 * p.rainfallMm / peak : 0}}/>
          </li>)}
        </ol>
        <div className="ticks" aria-hidden="true">
          {periods.map(p => <span key={p.periodStartAt}>{formatHktTime(p.periodStartAt)}</span>)}
          <span>{formatHktTime(prediction.coverageEndAt)}</span>
        </div>
        {result.rainNotice && <p>{result.rainNotice}</p>}
        <details className="rain-key">
          <summary>{observedLabel}</summary>
          {observedScope}
          {scope && rainCoverage(scope, true)}
          {rainWindow && <p>{data.location.localized ? data.location.label : "香港部分地區"} · {formatHktTime(prediction.periods[rainWindow.firstPeriodIndex].periodStartAt)} 至 {formatHktTime(prediction.periods[rainWindow.lastPeriodIndex].periodEndAt)} 有雨訊號</p>}
          <p>預報還有 {prediction.remainingCoverageMinutes} 分鐘。{data.location.localized ? "採用附近格點。" : "每段取十八區代表格點最高值，各段可能來自不同地區。"}半小時預測達 {RAINFALL_NOWCAST_SIGNAL_MM} 毫米視為有雨訊號。{periods[0].isPartiallyElapsed && "首段已開始，雨量包括已過去的時間。"}</p>
        </details>
      </> : <>
        <p>短時預報{reading(next, "")}，未計入判斷。</p>
        <p>{observedLabel}</p>
        {observedScope}
      </>}
    </section>
    <details>
      <summary>判斷依據</summary>
      {result.factors.length ? result.factors.map(f => <p key={f.id}>{f.detail}</p>) : <p>{result.summary}</p>}
      {result.ignoredFactors.map(f => <p key={f.id}>{f.label}未計入 · {f.message}</p>)}
      {aqhi.aqhi.status === "fresh" && aqhi.aqhi.place && <p>空氣風險採用{aqhi.aqhi.place}的讀數。</p>}
      <p>{data.location.note}</p>
    </details>
    {data.status === "partial" && <button className="again" onClick={retry}><SymbolIcon name="refresh"/>再查一次</button>}
    <details>
      <summary>天文台預報</summary>
      <p>{reading(forecast.description, forecast.description.value ?? "")}</p>
      {weather.source.status === "ok" && [...new Set([...weather.specialWeatherTips, ...weather.warningMessages])].map(t => <p key={t}>{t}</p>)}
    </details>
    <details id="sources">
      <summary>來源與時間</summary>
      {data.sources.map(source => <section className="source" key={source.id}>
        <a href={source.url} target="_blank" rel="noreferrer">{source.label} ↗</a>
        <p>{source.status === "ok" ? source.issues.length ? "部分可用" : "可用" : source.status === "stale" ? "已過時" : "未取得"}</p>
        <p>發布／確認 {formatHktDateTime(source.publishedAt)}<br/>擷取 {formatHktDateTime(source.retrievedAt)}</p>
      </section>)}
      <p>地區預報約每兩公里一格，實際情況會有差異。資料僅供參考，請以官方警告為準。</p>
    </details>
  </>;
}
