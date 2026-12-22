import { describe, it, expect } from 'vitest';
import { homeChapterHref, readingScene, resolveRouteScene, routeMotion, scenePlate } from '../../src/lib/observatory/route-scene';

describe('scene route context', () => {
  it('selects the same landscape for deep pages without turning on their WebGL renderer', () => {
    expect(readingScene('/research/topics/机器学习/')).toBe('structure');
    expect(readingScene('/reading/reviews/example/')).toBe('embodiment');
    expect(readingScene('/musings/example/')).toBe('observe');
    expect(scenePlate('orchestrate','dark')).toContain('canal-orchestrate-dark.webp');
    expect(scenePlate('signal-gate','light')).toContain('light-compact.webp');
    expect(routeMotion('/','/blog/',false)).toBe('enter');
    expect(routeMotion('/blog/','/blog/post/',false)).toBe('open');
    expect(routeMotion('/blog/post/','/blog/',false)).toBe('close');
    expect(routeMotion('/blog/post/','/blog/next/',false)).toBe('next');
    expect(routeMotion('/research/','/blog/',true)).toBe('previous');
    expect(routeMotion('/blog/','/',true)).toBe('leave');
  });
  it('keeps explicit entry viewpoints on reload without leaking them into article routes', () => {
    expect(resolveRouteScene('/blog/', '?scene=signal-gate')).toBe('signal-gate');
    expect(resolveRouteScene('/blog/', '')).toBe('observe');
    expect(resolveRouteScene('/about', '?scene=invalid')).toBe('archive-afterlight');
    expect(resolveRouteScene('/blog/article/', '?scene=signal-gate')).toBeUndefined();
  });
  it('returns to the originating chapter or the parent section from a detail page', () => {
    expect(homeChapterHref('/blog/', '?scene=signal-gate')).toBe('/');
    expect(homeChapterHref('/research/notes/topic/')).toBe('/#structure');
    expect(homeChapterHref('/reading/books/title/')).toBe('/#embodiment');
    expect(homeChapterHref('/about/')).toBe('/#archive-afterlight');
    expect(homeChapterHref('/404')).toBe('/');
  });
});
