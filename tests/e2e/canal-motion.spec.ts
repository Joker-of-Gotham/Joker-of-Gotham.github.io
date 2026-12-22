import { test, expect } from '@playwright/test';

for (const width of [1280, 390]) {
  test(`camera keeps a readable chapter at a halfway scroll and resumes after reading at ${width}px`, async ({page}, info) => {
    test.setTimeout(75_000);
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', e => { if (/THREE\.WebGLProgram|GL_INVALID|shader error/i.test(e.text())) errors.push(e.text()); });
    await page.setViewportSize({width, height: width===390 ? 844 : 800});
    await page.goto('/');
    const city=page.locator('[data-observatory-root]');
    await expect(city).toHaveAttribute('data-render-state','ready',{timeout:30000});
    await expect(city).toHaveAttribute('data-animation-active','true');
    await page.evaluate(() => Reflect.set(window,'originalCanvas',document.querySelector('[data-observatory-canvas]')));
    const capture = async (name:string) => page.screenshot({path:info.outputPath(name+'.jpg'), quality:90});
    await capture('home');
    const move = async (chapter:number) => page.evaluate(target=>{
      const sections = [...document.querySelectorAll('[data-observatory-chapter]')];
      const offset = (index:number) => scrollY + sections[index].getBoundingClientRect().top;
      const i = Math.floor(target);
      scrollTo({top: offset(i)+(offset(i+1)-offset(i))*(target-i), behavior:'instant'});
    }, chapter);
    for(const stop of [.5, 2.49, .51]){
      await move(stop);
      await expect.poll(async()=>Math.abs(Number(await city.getAttribute('data-camera-progress'))-stop)).toBeLessThan(.012);
      await expect.poll(()=>city.evaluate(root => {
        const frames = [...root.querySelectorAll('.observatory-chapter-frame')].filter(frame =>
          !frame.hasAttribute('inert') && getComputedStyle(frame).opacity === '1');
        return frames.length === 1 && frames[0].closest('section')?.id === root.dataset.activeChapter;
      })).toBe(true);
    }
    await move(1);
    await expect(city).toHaveAttribute('data-camera-progress','1.00000');
    await capture('canal');
    await page.locator('.home-writing a.home-entry').first().click();
    await expect(page.locator('.article-heading')).toBeVisible();
    await expect(city).toHaveAttribute('data-animation-active','false');
    await expect(city.locator('.river-lights')).toHaveCSS('display', width > 1024 ? 'block' : 'none');
    await expect(page.locator('[data-passage]')).toHaveCount(0);
    await page.goBack();
    await expect(city).toHaveAttribute('data-animation-active','true');
    expect(await page.evaluate(()=>document.querySelector('[data-observatory-canvas]') === Reflect.get(window,'originalCanvas'))).toBe(true);
    await page.emulateMedia({reducedMotion:'reduce'});
    await expect(city).toHaveAttribute('data-render-state','static');
    await expect(page.locator('.observatory-chapter-frame:visible')).toHaveCount(6);
    expect(errors).toEqual([]);
  });
}

test('reading stays quiet with reduced motion, including a direct visit to the footer', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/blog/2026-08-14-agent-orchestration/');
  await expect(page.locator('.river-lights')).toHaveCSS('display', 'none');
  await expect(page.locator('.reveal-pending')).toHaveCount(0);
  const illustrations = page.locator('.archive-prose img[src^="/assets/"]');
  expect(await illustrations.count()).toBeGreaterThan(0);
  await expect(illustrations.and(page.locator('[width][height]'))).toHaveCount(await illustrations.count());
  await page.keyboard.press('End');
  await expect(page.locator('.archive-document-footer')).toBeInViewport();
  await expect(page.locator('.archive-related-section').last()).toHaveCSS('opacity', '1');
  await expect(page.locator('[data-route-landscape]')).toBeInViewport();
});
