import type { OutlookPayload, NormalizedMetric } from "@/lib/domain/outlook";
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
  return answer[mode][verdict === "suitable" ? 0 : verdict === "prepare" ? 1 : 2];
}

function reading<T>(metric: NormalizedMetric<T>, value: string) {
  if (metric.status === "notApplicable") return "不適用";
  if (metric.status === "stale") return "已過時";
  return metric.status === "fresh" && metric.value !== null ? value : "缺資料";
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
    <Actions key={mode} mode={mode} result={result}/>
    <dl className="readings">
      {signals.map(([name, value, risk]) => <div key={name}>
        <dt>{name}</dt>
        <dd>{value}{risk && <small>{risk}</small>}</dd>
      </div>)}
    </dl>
    <section className="rainfall" aria-label="雨量">
      {prediction && periods.length ? <>
        <div className="rain-title">
          <SymbolIcon name={peak ? "rain" : "drop"}/>
          <h3>{peak ? (data.location.localized ? "預計有雨" : "部分地區有雨") : "預計無雨"}</h3>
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
        <details className="rain-key">
          <summary>過去一小時 · {reading(weather.rainfallMm, weather.rainfallMm.value + " 毫米")}</summary>
          {rainWindow && <p>{data.location.localized ? data.location.label : "香港部分地區"} · {formatHktTime(prediction.periods[rainWindow.firstPeriodIndex].periodStartAt)} 至 {formatHktTime(prediction.periods[rainWindow.lastPeriodIndex].periodEndAt)} 有雨訊號</p>}
          <p>{data.location.localized ? "附近格點" : "十八區代表格點最高值"}，每段為完整半小時的預測總量，包含該段已過去的時間。</p>
        </details>
      </> : <>
        <p>短時預報{reading(next, "")}，未計入判斷。</p>
        <p>過去一小時 · {reading(weather.rainfallMm, weather.rainfallMm.value + " 毫米")}</p>
      </>}
    </section>
    <details>
      <summary>判斷依據</summary>
      {result.factors.length ? result.factors.map(f => <p key={f.id}>{f.detail}</p>) : <p>{result.summary}</p>}
      {result.ignoredFactors.map(f => <p key={f.id}>{f.label}未計入 · {f.message}</p>)}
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
