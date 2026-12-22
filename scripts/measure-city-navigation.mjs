// Run against a production preview, with other browser tests stopped.
// Each launch samples both the first tab and a clean context in the same process.
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';

const url = process.argv[2] ?? 'http://127.0.0.1:4321/';
const count = Number(process.argv[3] ?? 2);
if (!Number.isInteger(count) || count < 1 || count > 10) throw new Error('Expected 1–10 browser launches');
const output = 'artifacts/watercity';
await mkdir(output, {recursive:true});
const samples = [];

async function sample(browser, launch, tab) {
  const page = await browser.newPage({viewport:{width:1440,height:900}, colorScheme:'dark'});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  try {
    await page.addInitScript(() => {
      window.cityTrace = {tasks:[], swaps:[]};
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) cityTrace.tasks.push(Math.round(entry.duration));
      }).observe({type:'longtask', buffered:true});
      for (const event of ['before-preparation','after-swap','page-load']) {
        document.addEventListener('astro:' + event, () => cityTrace.swaps.push([event, Math.round(performance.now())]));
      }
    });
    await page.goto(url, {waitUntil:'domcontentloaded'});
    await page.waitForSelector('[data-observatory-root][data-render-state="ready"]', {state:'attached'});
    await page.waitForTimeout(850);
    const initial = await page.evaluate(() => {
      const root = document.querySelector('[data-observatory-root]');
      const poster = document.querySelector('[data-observatory-world-plate]').currentSrc;
      return {
        fcpMs:performance.getEntriesByName('first-contentful-paint')[0]?.startTime,
        posterKiB:Math.round(performance.getEntriesByName(poster)[0]?.encodedBodySize / 1024),
        firstFrameMs:Number(root.dataset.firstFrameMs), tier:root.dataset.qualityTier,
        longestStartupTaskMs:Math.max(0, ...cityTrace.tasks)
      };
    });
    async function navigate(link, target) {
      await page.evaluate(() => { cityTrace.tasks.length = cityTrace.swaps.length = 0; });
      await page.locator(link).click();
      await page.waitForSelector(target);
      await page.waitForFunction(() => cityTrace.swaps.some(([event]) => event === 'page-load'));
      await page.waitForTimeout(520);
      return page.evaluate(() => {
        const events = Object.fromEntries(cityTrace.swaps);
        const start = events['before-preparation'];
        return {
          swapMs: events['after-swap'] - start,
          pageLoadMs: events['page-load'] - start,
          longestTaskMs:Math.max(0, ...cityTrace.tasks)
        };
      });
    }
    const blog = await navigate('.home-intro a', 'a.journal-lead');
    const article = await navigate('a.journal-lead', '.article-heading h1');
    return {launch, tab, ...initial, blog, article, errors};
  } finally {
    await page.close();
  }
}

for (let i = 0; i < count; i++) {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    for (const tab of ['first','fresh-context']) {
      const result = await sample(browser, i + 1, tab);
      samples.push(result);
      console.log(JSON.stringify(result));
    }
  } finally {
    await browser.close();
  }
}
await writeFile(output + '/navigation.json', JSON.stringify(samples, null, 2) + '\n');
if (samples.some(s => s.errors.length)) process.exitCode = 1;
