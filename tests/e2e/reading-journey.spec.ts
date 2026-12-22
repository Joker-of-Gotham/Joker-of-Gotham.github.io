import { expect, test } from '@playwright/test';
const article = '/blog/2026-08-14-agent-orchestration/';

test('library to cover, adjacent article and back preserve the viewpoint, filter and live canvas', async ({ page }) => {
  test.setTimeout(65000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/blog/?scene=observe');
  const root = page.locator('[data-observatory-root]');
  await expect(root).toHaveAttribute('data-render-state','ready',{timeout:20000});
  await page.evaluate(() => {
    Reflect.set(window, 'firstCanvas', document.querySelector('[data-observatory-canvas]'));
    document.addEventListener('astro:before-swap', e => {
      const source = document.querySelector('[data-passage="cover"]');
      void e.viewTransition.ready.then(() => {
        if (source && document.querySelector('.archive-document-cover[data-passage="cover"]')) {
          Reflect.set(window,'matchedCover',true);
        }
      }, () => {});
    });
  });
  await page.locator('#blog-query').fill('orchestration');
  const results = new URL(page.url());
  await page.locator('a.journal-entry[href="' + article + '"]').click();
  await expect(page.locator('.article-heading h1')).toContainText('Agent Orchestration');
  await expect.poll(() => page.evaluate(() => Reflect.get(window,'matchedCover'))).toBe(true);
  await expect(root).toHaveAttribute('data-animation-active','false');
  await expect(page.locator('[data-route-landscape]')).toHaveAttribute('data-route-landscape','observe');
  const next = page.locator('.article-neighbors [rel="next"]');
  const title = await next.locator('strong').innerText();
  await next.click();
  await expect(page.locator('.article-heading h1')).toHaveText(title);
  await expect(page.locator('.return-to-results')).toHaveAttribute('href', results.pathname + results.search);
  await page.goBack();
  await expect(page).toHaveURL(article);
  await page.goBack();
  await expect(page.locator('#blog-query')).toHaveValue('orchestration');
  await expect(root).toHaveAttribute('data-camera-progress', '1.00000');
  expect(await page.evaluate(() => Reflect.get(window,'firstCanvas') === document.querySelector('[data-observatory-canvas]'))).toBe(true);
  expect(errors).toEqual([]);
});

test('direct reading has a themed skyline without fetching the 3D runtime or home poster', async ({page}) => {
  const requests: string[] = [];
  page.on('request', r => requests.push(r.url()));
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({colorScheme:'dark', reducedMotion:'reduce'});
  await page.goto(article);
  const scene = page.locator('[data-route-landscape]');
  await expect(scene).toHaveCSS('background-image', /canal-observe-dark/);
  const title = page.locator('.article-heading h1');
  const cover = page.locator('.archive-document-cover');
  await expect(title).toHaveCSS('text-align','center');
  const titleBox = (await title.boundingBox())!;
  expect((await cover.boundingBox())!.y).toBeGreaterThan(titleBox.y + titleBox.height);
  await page.getByRole('link', {name:'跳至正文'}).click();
  await expect(page.locator('#article-body')).toBeInViewport();
  await expect.poll(() => page.locator('#article-body').evaluate(body =>
    body.getBoundingClientRect().top - document.querySelector('.site-nav')!.getBoundingClientRect().bottom
  )).toBeGreaterThanOrEqual(0);
  await page.evaluate(() => scrollTo({top: document.body.scrollHeight, behavior:'instant'}));
  await expect(page.locator('.content-back').last()).toHaveAttribute('href', '/blog/');
  await expect(page.locator('[data-observatory-root]')).toHaveCSS('position', 'fixed');
  expect(await scene.evaluate(element => {
    const box = element.getBoundingClientRect();
    return scrollY > innerHeight && box.top <= 0 && box.bottom >= innerHeight;
  })).toBe(true);
  await expect(scene).toBeVisible();
  await page.locator('[data-theme-toggle]').click();
  await expect(scene).toHaveCSS('background-image', /canal-observe-light/);
  expect(requests.filter(r=>/city\.worker|controller\.|tsukuyomi-world-v15/.test(r))).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('a blog post opened from a book keeps its book order and returns to that shelf after reload', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const book = '/reading/books/' + encodeURIComponent('Google 软件工程') + '/';
  await page.goto(book);
  await expect(page.locator('.content-back')).toHaveAttribute('href', '/reading/');
  const entries = page.locator('.folio-entry');
  const first = (await entries.first().getAttribute('href'))!;
  const second = (await entries.nth(1).getAttribute('href'))!;
  await entries.first().click();
  await expect(page).toHaveURL(first);
  const back = page.locator('.content-back');
  await expect(back.first()).toHaveAttribute('href', book);
  await expect(page.locator('.article-neighbors [rel="prev"]')).toHaveCount(0);
  await page.locator('.article-neighbors [rel="next"]').click();
  await expect(page).toHaveURL(second);
  await page.getByRole('link', {name:'跳至正文'}).click();
  await expect(page).toHaveURL(second + '#article-body');
  await page.reload();
  await expect(page.locator('.article-neighbors [rel="prev"]')).toHaveAttribute('href', first);
  await expect(page.locator('[data-route-landscape]')).toHaveAttribute('data-route-landscape', 'embodiment');
  await expect(page.locator('.home-site-nav [aria-current]')).toHaveAttribute('href', '/reading/');
  await expect(back.first()).toHaveAttribute('href', book);
  await expect(back.last()).toHaveAttribute('href', book);
  await back.last().click();
  await expect(page).toHaveURL(book);
  await expect(entries).toHaveCount(4);
  await page.goBack();
  await expect(page).toHaveURL(second + '#article-body');
  await expect(back.first()).toHaveAttribute('href', book);
  await page.goto(first);
  await expect(back.first()).toHaveAttribute('href', '/blog/');
  await page.locator('.writing-links a[data-book-title]').click();
  await expect(page).toHaveURL(book);
  await page.goBack();
  await expect(page).toHaveURL(first);
  await expect(back.first()).toHaveAttribute('href', '/blog/');
  await expect(page.locator('[data-route-landscape]')).toHaveAttribute('data-route-landscape', 'observe');
});

test('direct visits retain the full landscape and title order before scripts load', async ({browser}) => {
  const context = await browser.newContext({
    javaScriptEnabled: false, viewport: {width: 1280, height: 800}, colorScheme: 'light'
  });
  const page = await context.newPage();
  try {
    for (const [url, view] of [
      [article, 'observe'],
      ['/musings/after-the-answer/', 'observe'],
      ['/research/notes/video2task_goal_reward/', 'structure'],
      ['/reading/reviews/random-graphs/', 'embodiment'],
      ['/roadmap/engineering-writing-track/', 'structure'],
      ['/artifacts/campus-market-intel/', 'orchestrate']
    ]) {
      await page.goto(url);
      const scene = page.locator('[data-route-landscape]');
      await expect(scene).toHaveCSS('background-image', new RegExp('canal-' + view + '-light'));
      await expect(page.locator('.article-heading h1')).toHaveCSS('text-align','center');
      const heading = (await page.locator('.article-heading').boundingBox())!;
      const image = (await page.locator('.archive-document-cover').boundingBox())!;
      expect(image.y, url).toBeGreaterThan(heading.y + heading.height);
      await page.getByRole('link', {name:'跳至正文'}).click();
      await expect(page.locator('#article-body')).toBeInViewport();
      await page.evaluate(() => scrollTo({top:document.body.scrollHeight, behavior:'instant'}));
      const bounds = (await scene.boundingBox())!;
      expect(bounds.y, url).toBeLessThanOrEqual(0);
      expect(bounds.y + bounds.height, url).toBeGreaterThanOrEqual(800);
    }
  } finally {
    await context.close();
  }
});

test('a chapter remains readable while the city is still being built', async ({page}) => {
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  await page.context().route(/\/city\.worker[.-]/, async route => {
    await waiting;
    await route.continue();
  });
  const root = page.locator('[data-observatory-root]');
  try {
    await page.goto('/', {waitUntil: 'domcontentloaded'});
    await expect(root).toHaveAttribute('data-dom-motion', 'active');
    await page.locator('#observe').evaluate(el => el.scrollIntoView({behavior:'instant'}));
    await expect(page.locator('.home-writing')).toHaveCSS('visibility', 'visible');
    await expect(root).toHaveAttribute('data-render-state', 'loading');
  } finally {
    release();
  }
  await expect(root).toHaveAttribute('data-render-state', 'ready', {timeout:20000});
  await expect(root).toHaveAttribute('data-camera-progress', '1.00000');
  await expect(page.locator('.home-writing')).toHaveCSS('visibility', 'visible');
});
