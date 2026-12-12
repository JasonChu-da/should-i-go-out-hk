import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import type {
  OutlookPayload,
  RainfallNowcastValue,
} from "../lib/domain/outlook";
import type { LocationId } from "../lib/location/districts";
import { buildOutlookFixture } from "./fixtures/outlook";

const APP_ORIGIN = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3100";

type ApiResponder = (
  locationId: LocationId,
  requestIndex: number,
) => unknown;

let unexpectedBrowserErrors: string[] = [];

test.beforeEach(async ({ page }) => {
  unexpectedBrowserErrors = [];
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      !message
        .text()
        .includes("was delivered in report-only mode, but does not specify a 'report-to'")
    ) {
      unexpectedBrowserErrors.push(`console: ${message.text()}`);
    }
  });
  page.on("pageerror", (error) => {
    unexpectedBrowserErrors.push(`pageerror: ${error.message}`);
  });
});

test.afterEach(() => {
  expect(unexpectedBrowserErrors).toEqual([]);
});

async function mockOutlookApi(
  page: Page,
  responder: ApiResponder = (locationId) =>
    buildOutlookFixture(locationId),
): Promise<string[]> {
  const requestedLocations: string[] = [];

  await page.route("**/api/outlook?*", async (route) => {
    const url = new URL(route.request().url());
    const locationId = (url.searchParams.get("location") ??
      "hong-kong") as LocationId;
    const requestIndex = requestedLocations.length;
    requestedLocations.push(locationId);

    await route.fulfill({
      status: 200,
      contentType: "application/json; charset=utf-8",
      body: JSON.stringify(responder(locationId, requestIndex)),
    });
  });

  return requestedLocations;
}

async function openSuccessfulHomepage(page: Page): Promise<string[]> {
  const requestedLocations = await mockOutlookApi(page);
  await page.goto("/");
  await expect(page.locator(".signal")).toBeVisible();
  return requestedLocations;
}

async function expectNoA11yViolations(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();

  expect(
    violations.map(({ id, impact, nodes }) => ({
      id,
      impact,
      targets: nodes.map((node) => node.target),
    })),
  ).toEqual([]);
}

async function expectBackgroundSource(page: Page, path: string): Promise<void> {
  await expect
    .poll(() =>
      page
        .locator(".weather-background-layer.is-current .weather-background-image")
        .evaluate((image: HTMLImageElement) =>
          image.currentSrc ? new URL(image.currentSrc).pathname : "",
        ),
    )
    .toBe(path);
}

async function selectPreviewScene(page: Page, id: string): Promise<void> {
  const button = page.getByRole("button").filter({ hasText: id });
  await expect
    .poll(
      async () => {
        if ((await button.getAttribute("aria-pressed")) !== "true") {
          await button.click();
        }
        return button.getAttribute("aria-pressed");
      },
      { timeout: 5_000 },
    )
    .toBe("true");
}

function withFutureRain(payload: OutlookPayload): OutlookPayload {
  const forecast = payload.rainfallNowcast.forecast;
  if (!forecast.value) throw new Error("E2E fixture 缺少降雨預報");
  const amounts = [0, 1.8, 0, 0] as const;
  const periods = forecast.value.periods.map((period, index) => ({
    ...period,
    rainfallMm: amounts[index],
  })) as unknown as RainfallNowcastValue["periods"];

  return {
    ...payload,
    rainfallNowcast: {
      ...payload.rainfallNowcast,
      forecast: {
        ...forecast,
        value: {
          ...forecast.value,
          periods,
          firstRainWindow: {
            firstPeriodIndex: 1,
            lastPeriodIndex: 1,
          },
          peakRainPeriodIndex: 1,
        },
      },
    },
  };
}

function withDegradedNowcast(
  payload: OutlookPayload,
  status: "stale" | "failed" | "malformed",
): OutlookPayload {
  const stale = status === "stale";
  const issue =
    status === "malformed"
      ? "未來降雨預報資料格式異常。"
      : status === "failed"
        ? "未來降雨預報服務回應逾時。"
        : "";
  const source = {
    ...payload.rainfallNowcast.source,
    status: stale ? ("stale" as const) : ("unavailable" as const),
    publishedAt: stale ? payload.rainfallNowcast.source.publishedAt : null,
    rawPublishedAt: stale
      ? payload.rainfallNowcast.source.rawPublishedAt
      : null,
    issues: issue ? [issue] : [],
  };
  return {
    ...payload,
    status: "partial",
    rainfallNowcast: {
      forecast: {
        ...payload.rainfallNowcast.forecast,
        status,
        value: stale ? payload.rainfallNowcast.forecast.value : null,
        label: "未來降雨預報",
        place: stale ? payload.rainfallNowcast.forecast.place : null,
        publishedAt: stale
          ? payload.rainfallNowcast.forecast.publishedAt
          : null,
        rawPublishedAt: stale
          ? payload.rainfallNowcast.forecast.rawPublishedAt
          : null,
        message: stale ? "資料可能已過時，不會用於計分。" : issue,
      },
      source,
    },
    sources: payload.sources.map((item) =>
      item.id === "rainfallNowcast" ? source : item,
    ),
  };
}

function withThunderstormWarning(payload: OutlookPayload): OutlookPayload {
  return {
    ...payload,
    warnings: {
      ...payload.warnings,
      items: [
        {
          family: "WTS",
          code: "WTS",
          name: "雷暴警告",
          actionCode: "ISSUE",
          type: "雷暴警告",
          issueTime: "2026-07-27T05:30:00.000Z",
          updateTime: "2026-07-27T05:55:00.000Z",
          expireTime: null,
        },
      ],
    },
  };
}

function withStaleIconFreshObservedRain(
  payload: OutlookPayload,
  rainfallMm = 1.2,
): OutlookPayload {
  return {
    ...payload,
    weather: {
      ...payload.weather,
      conditionIcons: {
        ...payload.weather.conditionIcons,
        status: "stale",
        value: [62],
        message: "天氣圖示可能已過時，不會單獨用於場景判斷。",
      },
      rainfallMm: {
        ...payload.weather.rainfallMm,
        status: "fresh",
        value: rainfallMm,
        message: "資料在可接受更新時間內。",
      },
      icons: [62],
    },
  };
}

function withRecoverableNowcastIssue(
  payload: OutlookPayload,
): OutlookPayload {
  const source = {
    ...payload.rainfallNowcast.source,
    issues: ["已略過非代表格點的無效雨量。"],
  };
  return {
    ...payload,
    status: "partial",
    rainfallNowcast: { ...payload.rainfallNowcast, source },
    sources: payload.sources.map((item) =>
      item.id === "rainfallNowcast" ? source : item,
    ),
  };
}

function withUnavailableWarnings(payload: OutlookPayload): OutlookPayload {
  const source = {
    ...payload.warnings.source,
    status: "unavailable" as const,
    issues: ["警告服務暫時不可用。"],
  };
  return {
    ...payload,
    status: "partial",
    warnings: {
      items: [],
      isSnapshotComplete: false,
      source,
    },
    sources: payload.sources.map((item) =>
      item.id === "warnings" ? source : item,
    ),
  };
}

test("Weather Scene Preview 可驗收全部 21 個背景狀態", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/scene-preview");

  for (const period of ["day", "dusk", "night"]) {
    for (const scene of [
      "clear",
      "cloudy",
      "overcast",
      "rain",
      "storm",
      "hot",
      "neutral",
    ]) {
      const id = `${scene}-${period}`;
      await selectPreviewScene(page, id);
      await expectBackgroundSource(
        page,
        `/weather/scenes/${period}/${scene === "neutral" ? "clear" : scene}-desktop.webp`,
      );
    }
  }
});

test("首屏只留地區、時間與氣溫；點燈可核對完整來源", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-12T19:38:00+08:00"));
  const assets: string[] = [];
  page.on("request", request => assets.push(request.url()));
  await openSuccessfulHomepage(page);
  expect(assets.some(url => url.includes("/weather/scenes/") || url.includes("-v1.png"))).toBe(false);
  await expect(page.locator(".conditions")).toContainText("30°");
  await expect(page.locator("time")).toHaveText("19:38");
  await expect(page.locator(".kit svg")).toHaveCount(3);
  await expect(page.locator(".crossing")).toHaveAttribute("data-verdict", "prepare");
  await expectNoA11yViolations(page);
  await page.locator(".signal").click();
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "7");
  await expect(page.locator(".action")).toHaveCount(3);
  await expect(page.getByText("預計無雨")).toBeVisible();
  await expect(page.locator(".timeline b")).toHaveCount(0);
  await page.getByRole("button", { name: "補水", exact: true }).click();
  await expect(page.locator(".advice")).toContainText("補充水分");
  await page.getByRole("button", { name: "加強防曬", exact: true }).click();
  await expect(page.locator(".advice")).toContainText("戴帽");
  await expect(page.locator(".timeline li")).toHaveCount(4);
  await expect(page.locator(".readings dt")).toHaveCount(4);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "數據與來源" }).click();
  await expect(page.locator("#sources")).not.toHaveAttribute("open", "");
  await page.locator("#sources summary").click();
  await expect(page.locator(".source a")).toHaveCount(5);
  await expect(page.locator(".source").first()).toContainText("擷取");
  await page.locator(".source").last().scrollIntoViewIfNeeded();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "數據與來源" }).click();
  await expect(page.locator(".brief details[open]")).toHaveCount(0);
  await expect(page.locator(".answer")).toBeInViewport();
  expect(await page.locator(".brief").evaluate(node => node.scrollTop)).toBe(0);
  await expectNoA11yViolations(page);
});

test("離線清掉信號與預報，重連重新評估", async ({ page }) => {
  const requests = await openSuccessfulHomepage(page);
  await page.locator(".signal").click();
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "連線中斷" })).toBeVisible();
  await expect(page.locator(".signal, .kit, .timeline")).toHaveCount(0);
  await expectNoA11yViolations(page);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.locator(".signal")).toBeVisible();
  expect(requests.length).toBeGreaterThan(1);
});

test("載入時沒有舊結果，能預選晾衣", async ({ page }) => {
  let finish!: () => void;
  const gate = new Promise<void>(resolve => { finish = resolve; });
  await page.route("**/api/outlook?*", async route => {
    await gate;
    await route.fulfill({ json: buildOutlookFixture("hong-kong") });
  });
  await page.goto("/");
  try {
    await expect(page.locator(".waiting")).toBeVisible();
    await expect(page.locator(".signal,.kit,.conditions")).toHaveCount(0);
    await page.getByRole("button", { name: "晾衣" }).click();
  } finally { finish(); }
  await expect(page.locator("main")).toHaveAttribute("data-verdict", "suitable");
  await expect(page.locator(".kit")).toHaveAccessibleName(/潮濕/);
});

test("切換活動時提示列顯隱不移動燈框與時間", async ({ page }) => {
  await mockOutlookApi(page, id => {
    const data = buildOutlookFixture(id);
    data.weather.temperatureC.value = 20;
    data.weather.uvIndex.value = 2;
    data.weather.humidityPercent.value = 95;
    data.aqhi.aqhi.value = { value: 4, display: "4" };
    data.aqhi.healthRisk = "Moderate";
    return data;
  });
  await page.setViewportSize({ width: 400, height: 820 });
  await page.goto("/");
  await expect(page.locator(".signal")).toBeVisible();
  await expect(page.locator(".kit")).toHaveCount(0);
  for (const [width, height] of [[400, 820], [320, 568], [1280, 900]]) {
    await page.setViewportSize({ width, height });
    const bounds = () => page.locator(".signal, .conditions, .modes").evaluateAll(nodes =>
      nodes.map(node => node.getBoundingClientRect().toJSON()));
    const initial = await bounds();
    for (const index of [1, 2, 0]) {
      await page.locator(".modes button").nth(index).click();
      await expect(page.locator(".kit")).toHaveCount(index === 0 ? 0 : 1);
      expect(await bounds()).toEqual(initial);
    }
  }
});

test("改活動不重新下載，信號與分數跟隨所選活動", async ({ page }) => {
  const requests = await openSuccessfulHomepage(page);
  const count = requests.length;
  await page.getByRole("button", { name: "跑步或騎車" }).click();
  await expect(page.locator("main")).toHaveAttribute("data-verdict", "avoid");
  await page.locator(".kit").click();
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "2");
  await page.getByText("判斷依據").click();
  await expect(page.getByText(/空氣質素健康指數 7/)).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "晾衣" }).click();
  await expect(page.locator("main")).toHaveAttribute("data-verdict", "suitable");
  await page.locator(".signal").click();
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "9");
  expect(requests.length).toBe(count);
});

test("定位成功時只有沙田識別碼送往 API", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"], { origin: APP_ORIGIN });
  await context.setGeolocation({ latitude: 22.3872, longitude: 114.1953 });
  const locations = await mockOutlookApi(page);
  await page.goto("/");
  await expect(page.locator(".location-name")).toHaveText("沙田");
  await expect(page.locator(".signal")).toBeVisible();
  expect(locations).toContain("sha-tin");
  expect(locations.every(id => ["hong-kong", "sha-tin"].includes(id))).toBe(true);
});

test("拒絕定位可鍵盤選區，保留焦點與全港選項", async ({ page, context }) => {
  await context.clearPermissions();
  const requests = await openSuccessfulHomepage(page);
  await page.locator(".place").focus();
  await expect(page.locator(".place")).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("Enter");
  await expect(page.getByText("無法定位，可自行選區。")).toBeVisible();
  await expect(page.locator(".places button")).toHaveCount(19);
  await page.getByRole("button", { name: "中西區" }).press("Enter");
  await expect(page.locator(".place")).toBeFocused();
  await expect(page.locator(".location-name")).toHaveText("中西區");
  await expect(page.locator("main")).toHaveAttribute("data-scene", "rain");
  expect(requests.at(-1)).toBe("central-and-western");
});

test("選區及詳情可按背景或 Escape 關閉，背景控制項不可聚焦", async ({ page }) => {
  await page.setViewportSize({width:360, height:568});
  await openSuccessfulHomepage(page);
  for (const trigger of [".place", ".signal"]) {
    await page.locator(trigger).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.locator(".modes button").first().evaluate(button => button.focus());
    await expect(page.locator(".modes button").first()).not.toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.locator(trigger).click();
    await page.mouse.click(2, 2);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
});

test("本機時鐘跨分鐘更新，換區圖示過時仍保留維港動態", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-12T19:38:00+08:00") });
  await mockOutlookApi(page, id => {
    const data = buildOutlookFixture(id);
    return id === "kwun-tong" ? withStaleIconFreshObservedRain(data, 0) : data;
  });
  await page.goto("/");
  await expect(page.locator("time")).toHaveText("19:38");
  await page.clock.fastForward(60000);
  await expect(page.locator("time")).toHaveText("19:39");
  await page.locator(".place").click();
  await page.getByRole("button", { name: "觀塘" }).click();
  await expect(page.locator("main")).toHaveAttribute("data-outlook-state", "ready");
  await expect(page.locator("main")).toHaveAttribute("data-scene", "neutral");
  await expect(page.locator(".ferry")).toHaveCSS("animation-play-state", "running");
  await expect(page.locator(".showers")).toHaveCount(0);
});

test("歷史雨量與過時圖示不觸發雨景，換區清除雨線", async ({page}) => {
  await mockOutlookApi(page, id => {
    const data = buildOutlookFixture(id);
    if (id === "central-and-western") return withStaleIconFreshObservedRain(data);
    if (id === "wan-chai") return withThunderstormWarning(data);
    return data;
  });
  await page.goto("/");
  await expect(page.locator("main")).toHaveAttribute("data-scene", "clear");
  for (const [district, scene] of [["中西區","neutral"],["灣仔","storm"],["沙田","clear"]]) {
    await page.locator(".place").click();
    await page.getByRole("button", { name: district }).click();
    await expect(page.locator("main")).toHaveAttribute("data-scene", scene);
    await expect(page.locator(".showers")).toHaveCount(scene === "storm" ? 1 : 0);
  }
});

test("19:52 全港最高 1 毫米但至 21:36 無雨，三個模式都不當成正在下雨", async ({page}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await mockOutlookApi(page, () => {
    const data = buildOutlookFixture();
    const now = "2026-07-27T11:52:00.000Z";
    const published = "2026-07-27T11:36:00.000Z";
    data.generatedAt = now;
    for (const source of data.sources) {
      source.retrievedAt = now;
      source.publishedAt = published;
      source.rawPublishedAt = "2026-07-27T19:36:00+08:00";
    }
    for (const metric of [data.weather.conditionIcons, data.weather.rainfallMm, data.weather.temperatureC,
      data.weather.humidityPercent, data.forecast.description, data.aqhi.aqhi, data.rainfallNowcast.forecast]) {
      metric.publishedAt = published;
      metric.rawPublishedAt = data.weather.source.rawPublishedAt;
    }
    const forecast = data.rainfallNowcast.forecast.value!;
    forecast.periods.forEach((period, i) => {
      period.periodStartAt = new Date(Date.parse(published) + i * 1_800_000).toISOString();
      period.periodEndAt = new Date(Date.parse(published) + (i + 1) * 1_800_000).toISOString();
    });
    forecast.coverageEndAt = forecast.periods[3].periodEndAt;
    forecast.remainingCoverageMinutes = 104;
    data.weather.rainfallMm.value = 1;
    data.weather.rainfallScope = { validDistricts: 18, wetDistricts: ["sai-kung"] };
    data.weather.temperatureC.value = 21;
    data.weather.humidityPercent.value = 91;
    data.weather.conditionIcons.value = data.weather.icons = [70];
    Object.assign(data.weather.uvIndex, { status: "notApplicable", value: null, publishedAt: null, rawPublishedAt: null });
    data.aqhi.aqhi.value = { value: 4, display: "4" };
    data.aqhi.healthRisk = "Moderate";
    return data;
  });
  await page.goto("/");
  for (const [name, score, action] of [["外出","9","留意路滑"],["跑步或騎車","6","留意路滑"],["晾衣","5","通風晾衣"]]) {
    await page.getByRole("button", { name, exact: true }).click();
    await expect(page.locator("main")).toHaveAttribute("data-scene", "clear");
    await expect(page.locator(".showers")).toHaveCount(0);
    await page.locator(".signal").click();
    await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", score);
    await expect(page.locator(".actions")).toContainText(action);
    await expect(page.locator(".actions")).not.toContainText("傘");
    await expect(page.locator(".rain-title")).toContainText("預計無雨至 21:36");
    await expect(page.locator(".rain-key summary")).toContainText("各區最高 1 毫米");
    await page.keyboard.press("Escape");
  }
});

test("只預報稍後下雨，保留晴景及實際雨段", async ({page}) => {
  await mockOutlookApi(page,id => withFutureRain(buildOutlookFixture(id)));
  await page.goto("/");
  await expect(page.locator("main")).toHaveAttribute("data-scene","clear");
  await page.locator(".signal").click();
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow","6");
  await expect(page.locator(".timeline b")).toHaveText("1.8");
  await expect(page.locator(".timeline")).toContainText("1.8 毫米");
  await expect(page.getByText("部分地區有雨")).toBeVisible();
  await page.locator(".rain-key summary").click();
  await expect(page.getByText(/香港部分地區.*有雨訊號/)).toBeVisible();
});

for (const status of ["stale","failed","malformed"] as const) {
  test(`預報 ${status} 不用於判斷，提示可重試`, async ({page}) => {
    await mockOutlookApi(page, (id, i) => i ? buildOutlookFixture(id) : withDegradedNowcast(buildOutlookFixture(id),status));
    await page.goto("/");
    await page.getByText("雨勢預測不完整").click();
    await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow","7");
    await expect(page.locator(".timeline")).toHaveCount(0);
    await page.getByRole("button",{name:"再查一次"}).click();
    await expect(page.locator(".timeline li")).toHaveCount(4);
    await expect(page.locator(".notice")).toHaveCount(0);
  });
}

test("可恢復的預報附註不在首頁誤報",async({page})=>{
  await mockOutlookApi(page,id => withRecoverableNowcastIssue(buildOutlookFixture(id)));
  await page.goto("/");
  await expect(page.locator(".signal")).toBeVisible();
  await expect(page.locator(".notice")).toHaveCount(0);
});

test("有效及無法核實的警告均在首屏直接展示",async({page})=>{
  await mockOutlookApi(page,(id,i) => i ? withUnavailableWarnings(buildOutlookFixture(id)) : withThunderstormWarning(buildOutlookFixture(id)));
  await page.goto("/");
  await expect(page.locator(".notice")).toContainText("雷暴警告");
  await expect(page.locator("main")).toHaveAttribute("data-verdict","avoid");
  await page.locator(".place").click();
  await page.getByRole("button",{name:"灣仔"}).click();
  await expect(page.locator(".notice")).toContainText("警告未核實");
  await expectNoA11yViolations(page);
});

test("錯誤資料沒有信號，可重試", async ({page}) => {
  await mockOutlookApi(page,(id,i)=> i ? buildOutlookFixture(id) : {});
  await page.goto("/");
  await expect(page.getByRole("heading",{name:"未能取得觀測"})).toBeVisible();
  await expect(page.locator(".signal")).toHaveCount(0);
  await expectNoA11yViolations(page);
  await page.getByRole("button",{name:"重新嘗試"}).click();
  await expect(page.locator(".signal")).toBeVisible();
});

test("關閉動態可保存，減少動態偏好下仍見雨景",async({page})=>{
  await mockOutlookApi(page,()=>buildOutlookFixture("central-and-western"));
  await page.goto("/");
  const ferry = page.locator(".ferry");
  await expect(page.locator(".waterfront")).toHaveAttribute("data-motion", "on");
  await expect(ferry).toHaveCSS("animation-play-state", "running");
  await page.locator(".motion").click();
  await expect(ferry).toHaveCSS("animation-play-state", "paused");
  await ferry.evaluate(el => Promise.all(el.getAnimations().map(a => a.ready)).then(() => undefined));
  const paused = await ferry.evaluate(el => getComputedStyle(el).transform);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await ferry.evaluate(el => getComputedStyle(el).transform)).toBe(paused);
  await page.locator(".motion").click();
  await expect(ferry).toHaveCSS("animation-play-state", "running");
  await page.locator(".motion").click();
  await page.reload();
  await expect(page.locator(".waterfront")).toHaveAttribute("data-motion","off");
  await page.emulateMedia({reducedMotion:"reduce"});
  await expect(page.locator(".showers")).toBeVisible();
  expect(await page.evaluate(()=>document.getAnimations().filter(a=>a.playState==="running").length)).toBe(0);
});

test("手機單屏、深淺顏色偏好與觸控尺寸", async ({page}) => {
  await openSuccessfulHomepage(page);
  for (const [width,height] of [[320,568],[360,800],[390,844],[416,896],[768,1024],[1280,720]]) {
    await page.setViewportSize({width,height});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    expect(await page.locator(".modes").evaluate(node=>node.getBoundingClientRect().bottom)).toBeLessThanOrEqual(height);
    expect(await page.locator("main button:visible").evaluateAll(nodes=>Math.min(...nodes.map(n=>n.getBoundingClientRect().height)))).toBeGreaterThanOrEqual(44);
  }
  for (const colorScheme of ["dark","light"] as const) {
    await page.emulateMedia({colorScheme});
    await page.locator(".place").click();
    await expectNoA11yViolations(page);
    await page.keyboard.press("Escape");
  }
});
