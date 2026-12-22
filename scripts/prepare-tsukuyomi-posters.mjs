import sharp from "sharp";
import { mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";

// Run with a local preview. Each plate comes from the live scene at its own aspect ratio.
const source = resolve("artifacts/watercity");
const output = resolve("public/assets/img/observatory");
await mkdir(source, { recursive: true });
await mkdir(output, { recursive: true });
const manifest = [];
const { chromium } = await import("playwright");
const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const colorScheme of ["dark", "light"]) {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme, reducedMotion: "no-preference"
    });
    await page.goto(process.argv[2] || "http://127.0.0.1:4321/", { waitUntil: "domcontentloaded" });
    await page.locator('[data-world-version="15"][data-render-state="ready"]').waitFor({ state: "attached" });
    await page.addStyleTag({ content: `
      .observatory > :not(.observatory-visual), .observatory > :not(.observatory-visual) *,
      .site-nav, .site-nav *, astro-dev-toolbar, .observatory-world-plate { visibility: hidden !important; }
    ` });
    for (const phone of [false, true]) {
      const name = phone ? (colorScheme === "dark" ? "phone" : "phone-day") : (colorScheme === "dark" ? "desktop" : "day");
      if (phone) await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForFunction(width => {
        const canvas = document.querySelector("[data-observatory-canvas]");
        return Math.abs(canvas.width / canvas.height - width / innerHeight) < .002 &&
          getComputedStyle(canvas).opacity === "1";
      }, phone ? 390 : 1440);
      await page.screenshot({ path: resolve(source, `${name}-world.png`) });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    const sections = page.locator('[data-observatory-chapter]');
    for (let i = 1; i < await sections.count(); i++) {
      const chapter = await sections.nth(i).getAttribute("data-observatory-chapter");
      await sections.nth(i).evaluate(el => el.scrollIntoView({ behavior: 'instant', block: 'start' }));
      await page.waitForFunction(index => {
        const root = document.querySelector('[data-observatory-root]');
        return root.dataset.cameraProgress === index.toFixed(5);
      }, i);
      const capture = await page.screenshot();
      const filename = `canal-${chapter}-${colorScheme}.webp`;
      const buffer = await sharp(capture).resize({width: 1280}).webp({quality: 75, effort: 5}).toBuffer();
      await writeFile(resolve(output, filename), buffer);
      manifest.push({ file: `/assets/img/observatory/${filename}`, bytes: buffer.length,
        sha256: createHash("sha256").update(buffer).digest("hex"), source: chapter });
    }
    await page.close();
  }
} finally {
  await browser.close();
}
for (const [theme, desktop, portrait] of [["dark", "desktop", "phone"], ["light", "day", "phone-day"]]) {
  for (const [suffix, capture, width] of [["", desktop, 2160], ["-compact", desktop, 1440], ["-portrait", portrait, 780]]) {
    const filename = `tsukuyomi-world-v15-${theme}${suffix}.webp`;
    const buffer = await sharp(resolve(source, `${capture}-world.png`)).resize({ width }).webp({ quality: suffix === "-compact" ? 77 : 82, effort: 6 }).toBuffer();
    await writeFile(resolve(output, filename), buffer);
    manifest.push({ file: `/assets/img/observatory/${filename}`, bytes: buffer.length,
      sha256: createHash("sha256").update(buffer).digest("hex"), source: `${capture}-world.png` });
  }
}
await writeFile(resolve(source, "poster-manifest.json"), JSON.stringify(manifest, null, 2));
await writeFile(resolve("docs/research/tsukuyomi-poster-manifest.json"), JSON.stringify(manifest, null, 2));
console.log(JSON.stringify(manifest, null, 2));
