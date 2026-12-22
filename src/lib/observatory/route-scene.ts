import { OBSERVATORY_CHAPTERS, type ObservatoryChapterId } from './types';

const routeScenes: Record<string, ObservatoryChapterId> = {
  '/blog/': 'observe', '/roadmap/': 'structure', '/artifacts/': 'orchestrate',
  '/about/': 'archive-afterlight', '/search/': 'archive-afterlight',
  '/research/': 'structure', '/reading/': 'embodiment', '/musings/': 'observe'
};

export function sceneForRoute(pathname: string): ObservatoryChapterId | undefined {
  return routeScenes[`${pathname.replace(/\/+$/, '')}/`];
}

export const cityStops: Record<ObservatoryChapterId, [string, string]> = {
  'signal-gate': ['水上鸟居', '首页'], observe: ['花灯长街', '文章'],
  structure: ['听雨桥', '研究'], orchestrate: ['望月楼', '作品'],
  embodiment: ['樱花庭', '阅读'], 'archive-afterlight': ['烟火水台', '关于我']
};

/** A reading page inherits the landscape, never the live renderer. */
export function readingScene(pathname: string): ObservatoryChapterId | undefined {
  return sceneForRoute('/' + pathname.split('/')[1]);
}

export function scenePlate(chapter: ObservatoryChapterId, theme: 'light' | 'dark') {
  const name = chapter === 'signal-gate' ? `tsukuyomi-world-v15-${theme}-compact` : `canal-${chapter}-${theme}`;
  return `/assets/img/observatory/${name}.webp`;
}

export function routeMotion(from: string, to: string, back: boolean) {
  const parts = (path: string) => path.split('/').filter(Boolean);
  const a = parts(from), b = parts(to);
  if (!a.length || !b.length) return b.length ? 'enter' : 'leave';
  if (a[0] !== b[0]) return back ? 'previous' : 'next';
  if (a.length !== b.length) return a.length < b.length ? 'open' : 'close';
  return back ? 'previous' : 'next';
}

export function resolveRouteScene(pathname: string, search: string): ObservatoryChapterId | undefined {
  const fallback = sceneForRoute(pathname);
  if (!fallback) return undefined;
  const requested = new URLSearchParams(search).get('scene');
  return OBSERVATORY_CHAPTERS.find(chapter => chapter === requested) ?? fallback;
}

/** Deep reading routes return to their section without waking a scene on the article. */
export function homeChapterHref(pathname: string, search = ''): string {
  const chapter = resolveRouteScene(pathname, search) ?? sceneForRoute('/' + pathname.split('/')[1]);
  return chapter && chapter !== 'signal-gate' ? '/#' + chapter : '/';
}
