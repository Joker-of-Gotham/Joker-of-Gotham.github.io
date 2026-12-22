import { readingScene, resolveRouteScene, routeMotion, scenePlate } from './observatory/route-scene';
import { OBSERVATORY_CHAPTERS, type ObservatoryChapterId } from './observatory/types';

const featureLinks = 'a:is(.journal-entry,.home-entry,.archive-record-link,.folio-entry)';
const heading = '.archive-masthead,.folio-masthead,.book-header,.article-heading h1,.archive-profile-header';
const pageKey = (url: URL) => url.pathname.replace(/\/+$/, '');
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches ||
  document.documentElement.dataset.motion === 'reduced';

function inView(element?: HTMLElement | null) {
  if (!element) return false;
  const box = element.getBoundingClientRect();
  return box.width > 0 && box.bottom > 0 && box.top < innerHeight && !element.closest('[inert],[hidden]');
}

function cardFor(doc: Document, destination: URL, source?: Element) {
  const clicked = source?.closest<HTMLAnchorElement>(featureLinks);
  const matches = (a: HTMLAnchorElement) => {
    const href = new URL(a.getAttribute('href')!, destination);
    return href.origin === destination.origin && pageKey(href) === pageKey(destination);
  };
  const link = clicked && matches(clicked) ? clicked :
    [...doc.querySelectorAll<HTMLAnchorElement>(featureLinks)].find(a => !a.hidden && matches(a));
  if (!link?.querySelector('img')) return;
  // A caption painted on top of a thumbnail should dissolve with its list,
  // not stretch to the full width of the opening photograph.
  return link.querySelector<HTMLElement>('.journal-media,.home-entry-image,.archive-record-media,.folio-entry-visual');
}

function titleFor(doc: Document, hash = '') {
  const active = doc.querySelector<HTMLElement>('[data-observatory-root]')?.dataset.activeChapter ?? (hash.slice(1) || undefined);
  return doc.querySelector<HTMLElement>(heading) ??
    doc.getElementById(active ?? 'signal-gate')?.querySelector<HTMLElement>('.observatory-chapter-frame');
}

function setLandscape(plate: HTMLElement, chapter: ObservatoryChapterId) {
  if (plate.dataset.routeLandscape === chapter) return;
  plate.dataset.routeLandscape = chapter;
  plate.style.setProperty('--dusk', 'url("' + scenePlate(chapter, 'dark') + '")');
  plate.style.setProperty('--dawn', 'url("' + scenePlate(chapter, 'light') + '")');
}

// A book may point at an existing blog post. Only accept a book that the
// destination article actually belongs to, and keep its canonical URL intact.
function useBook(doc: Document, path?: string) {
  if (!path?.startsWith('/reading/books/')) return false;
  const book = [...doc.querySelectorAll<HTMLAnchorElement>('.writing-links [data-book-title]')]
    .find(link => link.getAttribute('href') === path);
  if (!book) return false;
  const article = doc.querySelector<HTMLElement>('.archive-document');
  if (!article) return false;
  article.dataset.returnBook = path;
  const sequence = [...article.querySelectorAll<HTMLTemplateElement>('template[data-book-sequence]')]
    .find(template => template.dataset.bookSequence === path);
  if (sequence) article.querySelector('.article-neighbors')?.replaceWith(sequence.content);
  doc.querySelectorAll<HTMLAnchorElement>('.home-site-nav a').forEach(link => {
    if (link.getAttribute('href') === '/reading/') link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  article.querySelectorAll<HTMLAnchorElement>('.content-back').forEach(link => {
    link.setAttribute('href', path);
    const label = link.querySelector('[data-return-label]');
    if (label) label.textContent = `返回《${book.dataset.bookTitle}》`;
  });
  const plate = doc.querySelector<HTMLElement>('[data-route-landscape]');
  if (plate) setLandscape(plate, 'embodiment');
  return true;
}

function restoreReadingOrigin() {
  const article = document.querySelector<HTMLElement>('.archive-document');
  if (!article) return;
  const saved = history.state?.readingOrigin;
  if (!article.dataset.returnBook && saved?.article === location.pathname) useBook(document, saved.book);
  const book = article.dataset.returnBook;
  if (!book) return;
  const brand = document.querySelector<HTMLAnchorElement>('.site-nav .observatory-brand');
  if (brand) brand.href = '/#embodiment';
  if (saved?.article !== location.pathname || saved?.book !== book) {
    history.replaceState({ ...history.state, readingOrigin: { article: location.pathname, book } }, '');
  }
}

/** Keep the source view for a reading sequence. A direct visit still has
 * the canonical section artwork and the server-rendered directory links. */
function continueReading(next: Document, from: URL, to: URL, traversing: boolean) {
  const plate = next.querySelector<HTMLElement>('[data-scene-dormant] [data-route-landscape]');
  if (!plate) return;
  // Back/forward restores the target entry, even when the same post appears
  // twice in the history with a different source.
  const saved = history.state?.readingOrigin;
  const book = traversing
    ? (saved?.article === to.pathname ? saved.book : undefined)
    : from.pathname.startsWith('/reading/books/') ? from.pathname :
      document.querySelector<HTMLElement>('[data-return-book]')?.dataset.returnBook;
  if (useBook(next, book)) return;
  const current = document.querySelector<HTMLElement>('[data-observatory-root]');
  const prior = current?.querySelector<HTMLElement>('[data-route-landscape]')?.dataset.routeLandscape;
  const chapter = resolveRouteScene(from.pathname, from.search) ??
    OBSERVATORY_CHAPTERS.find(id => id === (prior ?? current?.dataset.activeChapter));
  if (!book && chapter && (from.pathname === '/' || readingScene(from.pathname) === readingScene(to.pathname))) {
    setLandscape(plate, chapter);
  }
  const trail = next.querySelector('.content-navigation');
  if (!trail) return;
  const filtered = [...from.searchParams.keys()].some(key => ['q','tag','year','collection','sort','category','status'].includes(key));
  const inherited = document.querySelector<HTMLAnchorElement>('.return-to-results');
  const href = filtered ? from.pathname + from.search : inherited?.getAttribute('href');
  if (!href || !href.startsWith('/') || href.startsWith('//') || href.split('?')[0] === to.pathname) return;
  const back = next.createElement('a');
  back.className = 'return-to-results';
  back.href = href;
  back.textContent = '返回筛选结果';
  trail.append(back);
}

/** Bind only the elements involved in this navigation. No timers delay the
 * router, and cancelled clicks cannot leave named elements in a later swap. */
export function installRouteMotion() {
  let generation = 0;
  let clear = () => {};
  document.addEventListener('astro:page-load', restoreReadingOrigin);
  // In-page links create a new history entry without an Astro page load.
  window.addEventListener('popstate', event => {
    if (!event.state && document.querySelector('[data-return-book]')) restoreReadingOrigin();
  });
  // A book link opened in a separate tab bypasses the client-side swap.
  if (document.referrer && !history.state?.readingOrigin) {
    const source = new URL(document.referrer);
    if (source.origin === location.origin) useBook(document, source.pathname);
  }
  restoreReadingOrigin();
  document.addEventListener('astro:before-swap', e => {
    // In-page filters update the current URL via replaceState, while Astro's
    // "from" can still be the unfiltered URL it originally loaded. On a
    // history traversal location may instead refer to the destination.
    const from = location.pathname === e.from.pathname ? new URL(location.href) : e.from;
    continueReading(e.newDocument, from, e.to, e.navigationType === 'traverse');
  });
  document.addEventListener('astro:before-preparation', event => {
    clear();
    const id = ++generation;
    if (reduced() || pageKey(event.from) === pageKey(event.to)) return;
    const html = document.documentElement;
    const source = event.sourceElement?.closest('a');
    const backward = event.direction === 'back' || source?.rel === 'prev';
    const kind = source?.matches('.content-back,.return-to-results') ? 'close' :
      source?.matches('.article-neighbors a') ? (backward ? 'previous' : 'next') :
      routeMotion(event.from.pathname, event.to.pathname, backward);
    const bound: HTMLElement[] = [];
    const mark = (element: HTMLElement | null | undefined, name: string) => {
      if (!element) return;
      element.dataset.passage = name;
      bound.push(element);
    };
    const cover = document.querySelector<HTMLElement>('.archive-document-cover');
    const thumbnail = cardFor(document, event.to, event.sourceElement);
    const outgoing = inView(thumbnail) ? thumbnail : undefined;
    const returning = !outgoing && inView(cover) && (kind === 'close' || kind === 'leave' || event.direction === 'back');
    html.dataset.routePending = '';
    html.dataset.routeMotion = kind;
    if (outgoing) mark(outgoing, 'cover');
    if (returning) mark(cover, 'cover');
    const title = titleFor(document);
    if (!outgoing && inView(title)) mark(title, 'depart');
    const beforeSwap = (swap: import('astro:transitions/client').TransitionBeforeSwapEvent) => {
      if (id !== generation || swap.signal.aborted) return;
      const next = swap.newDocument;
      next.documentElement.dataset.routeMotion = kind;
      next.documentElement.dataset.routeArriving = '';
      const target = outgoing ? next.querySelector<HTMLElement>('.archive-document-cover') :
        returning ? cardFor(next, event.from) : undefined;
      if (target) mark(target, 'cover');
      if (!returning || !target) mark(titleFor(next, event.to.hash), 'arrive');
      delete html.dataset.routePending;
      const finish = () => { if (id === generation) clear(); };
      void swap.viewTransition.finished.then(finish, finish);
    };
    clear = () => {
      document.removeEventListener('astro:before-swap', beforeSwap);
      for (const element of bound) delete element.dataset.passage;
      delete html.dataset.routePending;
      delete html.dataset.routeMotion;
      delete html.dataset.routeArriving;
      clear = () => {};
    };
    event.signal.addEventListener('abort', () => { if (id === generation) clear(); }, { once: true });
    document.addEventListener('astro:before-swap', beforeSwap, { once: true });
  });
}
