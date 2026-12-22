import { expect, test } from "@playwright/test";

test("the uncluttered home supports scrolling and a round trip on the same canvas", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto("/");
  const root = page.locator("[data-observatory-root]");
  const canvas = root.locator("[data-observatory-canvas]");
  await expect(root).toHaveAttribute("data-render-state", "ready", { timeout: 20_000 });
  await canvas.evaluate(node => Reflect.set(window, "journeyCanvas", node));
  await expect(page.locator(".city-voyage,.city-stops,[data-city-view],[data-city-pause]")).toHaveCount(0);
  await page.locator('#structure').evaluate(section => section.scrollIntoView({behavior:'instant'}));
  await expect(root).toHaveAttribute("data-camera-progress", "2.00000");
  await expect(root).toHaveAttribute("data-animation-active", "true");
  await page.locator(".home-research .home-links a").click();
  await expect(page).toHaveURL(/\/research\/\?scene=structure$/);
  await expect(page.locator(".observatory-brand")).toHaveAttribute("href", "/#structure");
  await page.locator(".observatory-brand").click();
  await expect(root).toHaveAttribute("data-active-chapter", "structure");
  await expect(page.locator(".home-research")).toBeVisible();
  expect(await canvas.evaluate(node => Reflect.get(window, "journeyCanvas") === node)).toBe(true);
  await expect(root).toHaveAttribute("data-animation-active", "true");
});

test("a direct chapter URL and changing OS motion preference restore usable reading frames", async ({ page }) => {
  test.setTimeout(60_000);
  const root = page.locator("[data-observatory-root]");
  await page.goto("/#orchestrate");
  await expect(root).toHaveAttribute("data-render-state", "ready", { timeout: 20_000 });
  await expect(root).toHaveAttribute("data-camera-progress", "3.00000");
  await expect(page.locator(".home-work")).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(root).toHaveAttribute("data-render-state", "static");
  await expect(page.locator(".city-voyage")).toBeHidden();
  await expect(page.locator(".observatory-chapter-frame:visible")).toHaveCount(6);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(root).toHaveAttribute("data-render-state", "ready", { timeout: 20_000 });
  await page.locator('#observe').evaluate(section => section.scrollIntoView({behavior:'instant'}));
  await expect(page.locator(".home-writing")).toBeVisible();
  await expect(page.locator(".home-writing")).not.toHaveAttribute("inert");
});
