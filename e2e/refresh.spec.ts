import { expect, test } from "@playwright/test";
import { buildOutlookFixture } from "./fixtures/outlook";

test("前景五分鐘更新、跨時段剔除過期預報，再次成功後恢復", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-13T21:00:00+08:00") });
  let requests = 0;
  await page.route("**/api/outlook?*", route => {
    requests++;
    if (requests === 2 || requests === 3) return route.fulfill({ json: {} });
    const data = buildOutlookFixture();
    if (requests > 3) data.weather.temperatureC.value = 26;
    return route.fulfill({ json: data });
  });
  await page.goto("/");
  await expect(page.locator(".signal")).toBeVisible();
  await page.locator(".signal").click();
  await expect(page.locator(".timeline")).toBeVisible();
  await page.clock.fastForward(301_000);
  await expect(page.locator(".brief").getByRole("alert")).toContainText("未能更新");
  await expect(page.locator(".timeline")).toBeVisible();
  await page.clock.fastForward(15 * 60_000);
  await expect(page.locator(".timeline")).toHaveCount(0);
  await expect(page.locator(".notice")).toContainText("雨勢預測不完整");
  await expect(page.locator(".conditions")).toContainText("30°");
  await expect.poll(() => requests).toBe(3);
  await page.clock.fastForward(301_000);
  await expect(page.locator(".timeline")).toBeVisible();
  await expect(page.locator(".conditions")).toContainText("26°");
  await expect(page.locator(".notice")).toHaveCount(0);
});

test("警告到期即核實並更新，毋須等下一次定時更新", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-13T21:00:00+08:00") });
  let requests = 0;
  await page.route("**/api/outlook?*", route => {
    const data = buildOutlookFixture();
    if (requests++ === 0) {
      data.warnings.items.push({
        code: "WRAINB", name: "黑色暴雨警告", actionCode: "ISSUE", family: "WRAIN",
        type: null, issueTime: null, updateTime: null,
        expireTime: new Date(Date.parse(data.generatedAt) + 30_000).toISOString(),
      });
    }
    return route.fulfill({ json: data });
  });
  await page.goto("/");
  await expect(page.locator(".notice")).toContainText("黑色暴雨警告");
  await page.clock.fastForward(31_000);
  await expect.poll(() => requests).toBe(2);
  await expect(page.locator(".notice")).toHaveCount(0);
  await expect(page.locator("main")).toHaveAttribute("data-verdict", "prepare");
});

test("從背景返回即重新核對資料，過期預報在新請求等候期間已移除", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-13T21:00:00+08:00") });
  let requests = 0;
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/outlook?*", async route => {
    if (requests++ > 0) await pending;
    await route.fulfill({ json: buildOutlookFixture() });
  });
  await page.goto("/");
  await expect(page.locator(".signal")).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.clock.fastForward(20 * 60_000);
  expect(requests).toBe(1);
  await page.evaluate(() => {
    Reflect.deleteProperty(document, "hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("pageshow"));
  });
  await expect(page.locator(".notice")).toContainText("雨勢預測不完整");
  await expect(page.locator(".timeline")).toHaveCount(0);
  await expect.poll(() => requests).toBe(2);
  release();
  await expect(page.locator(".notice")).toHaveCount(0);
  await expect(page.locator(".timeline")).toHaveCount(1);
});
