import { memo } from "react";
import type { WeatherSceneResult } from "@/lib/weather-scene/types";

// Vary the silhouettes while keeping the glazing sparse.
function street(count: number, base: number, spread: number) {
  const step = 1500 / count;
  return Array.from({ length: count }, (_, i) => {
    const height = base + (i * 43 + i * i * 13) % spread;
    const h = Math.abs(i * step - 750) < 105 ? Math.round(height * .68) : height;
    const w = Math.round(step * (.55 + (i * 7 % 9) / 22));
    return <g key={i} transform={`translate(${Math.round(i * step)} ${575 - h})`}>
      <path d={`M0 0h5v-6h${w - 10}v6h5v${h}H0Z`}/>
      <path d={`M${w} 0v${h}h-5V0Z`} fill="var(--haze)" opacity=".18"/>
      <path d={`M3 9h${w - 10}M3 24h${w / 3}M3 ${h - 12}h${w - 12}`}
        stroke="var(--haze)" opacity=".5" strokeWidth="1.5"/>
    </g>;
  });
}

const skyline = (
  <svg className="island" viewBox="0 0 1500 586" preserveAspectRatio="none">
    <path fill="var(--far)" opacity=".65" d="M0 320l150 24 87-42 121 72 141-22 130 55 190-76 111-22 144 79 96-19 200-85 130 27v275H0Z"/>
    <path fill="var(--far)" d="M0 401l228-46 202 84 188-64 91 14 110-58 110-22 68-36 85 90 72 16 116-29 230 70v166H0Z"/>
    <g fill="var(--near)" opacity=".86">{street(49, 74, 107)}</g>
    <path d="M249 163v86" stroke="var(--ink)" strokeWidth="2"/>
    <path fill="var(--ink)" d="M211 572V294l38-69 37 69v278Z"/>
    <path fill="var(--near)" d="M249 225l37 69v228h-22V294Z"/>
    <g className="bank">
      <path fill="var(--ink)" d="M685 575V207l43 41v86l41 42v199Z"/>
      <path fill="var(--near)" d="M685 207l43 41v86l-43 42Zm43 127 41 42-41 43Z"/>
      <path stroke="var(--window)" strokeWidth="3" fill="none" d="M700 222v-53m-14-16v54l42 127-43 42 84 85-41 41m0-254v266m0-95 41-43"/>
    </g>
    <path fill="var(--ink)" d="M958 556V204q0-40 16-61v-14h59v14q16 20 16 61v370Z"/>
    <path fill="var(--near)" opacity=".8" d="M1017 129h16v14q16 20 16 61v322h-24V182Z"/>
    <path stroke="var(--ink)" strokeWidth="3" d="M975 146v-26m10 26v-26m10 26v-26m10 26v-26m10 26v-26m10 26v-26"/>
    <path stroke="var(--haze)" opacity=".65" strokeWidth="3" d="M971 178v320m8-327v310m8-317v315m8-322v325m8-332v330m8-323v322m8-315v321"/>
    <g fill="var(--ink)" opacity=".9">{street(42, 47, 91)}</g>
    <g className="canopy">
      <path fill="var(--ink)" d="M33 573l28-24q172-15 254-81-23 50 111 105Z"/>
      <path fill="var(--near)" d="M82 554q137-13 207-51l39 51Z"/>
      <path fill="var(--window)" d="M60 549q169-17 255-81-67 67-255 81Z"/>
    </g>
    <path fill="var(--ink)" d="M0 572h1500v14H0Z"/>
    <g className="flock" fill="var(--ink)">
      {["translate(465 125)", "translate(524 94) scale(.66)", "translate(562 133) scale(.46)", "translate(1280 187) scale(.56)"].map(position =>
        <g key={position} transform={position}>
          <g className="gull">
            <path className="wing-left" d="M0 2Q-19-10-34-15Q-16-15 0-6Z"/>
            <path className="wing-right" d="M0 2Q13-19 33-24Q12-23 0-6Z"/>
          </g>
        </g>
      )}
    </g>
  </svg>
);

const waves = [0, 1, 2].map(layer =>
  Array.from({ length: 29 }, (_, n) => {
    const i = n * 3 + layer;
    return `M${(i * 137 + i * i * 17) % 1500} ${i * 53 % 314}h${12 + i * 17 % 58}`;
  }).join("")
);

const ferry = (
  <svg className="ferry" viewBox="0 0 570 165">
    <path className="wake" fill="#bde4de" opacity=".72" d="M0 155l241-13h300l-298 16 89 3Z"/>
    <g className="hull">
      <path fill="#103845" d="M200 112h366l-34 37H226Z"/>
      <path fill="#16645f" d="M205 112h356l-18 20H221Z"/>
      <path fill="#fff2c4" d="M235 62h295v52H235Z"/>
      <path fill="#103845" d="M228 59h310v6H228Zm0 28h310v6H228Zm76-46h149v19H304Zm59-25h30v25h-30Z"/>
      <path stroke="#103845" strokeWidth="15" strokeDasharray="12 4" d="M241 75h289M241 104h289"/>
      <path stroke="#a3cece" strokeWidth="10" strokeDasharray="12 5" d="M310 50h139"/>
      <path stroke="#103845" strokeWidth="3" d="M433 43V0"/>
      <path fill="#e65d48" d="M363 22h30v12h-30Z"/>
      <path className="pennant" fill="#e65d48" d="M432 2 397 7l35 6Z"/>
    </g>
  </svg>
);

export const Waterfront = memo(function Waterfront({ scene, motion }: {
  scene: WeatherSceneResult;
  motion: boolean;
}) {
  const bright = scene.scene === "clear" || scene.scene === "hot";
  return (
    <div className="waterfront" data-motion={motion ? "on" : "off"} aria-hidden="true">
      {bright && <div className="solar" />}
      <div className="vapour" />
      {skyline}
      <svg className="ripples" viewBox="0 0 1500 314" preserveAspectRatio="none">
        {waves.map(path => <path key={path} d={path} stroke="var(--haze)" opacity=".24" strokeWidth="1.5"/>)}
      </svg>
      {ferry}
      {scene.precipitation !== "none" && <div className="showers" data-level={scene.precipitation} />}
    </div>
  );
});
