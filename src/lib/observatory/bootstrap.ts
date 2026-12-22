import { loadCity } from "./load-city";
import { calculateAbsoluteScrollProgress } from "./timeline";
import { installAmbientAudio } from "./ambient-audio";
import type { AmbientAudioController } from "./ambient-audio";
import { decideObservatoryQuality } from "./quality-tier";
import { getResolvedObservatoryTheme } from "./theme";
import type { ObservatoryController } from "./controller";
import { cityStops, homeChapterHref, resolveRouteScene, scenePlate } from './route-scene';

const ROOT_SELECTOR = "[data-observatory-root]";

interface MountedObservatory {
  root: HTMLElement;
  abortController: AbortController;
  audio: AmbientAudioController | null;
  controller: ObservatoryController | null;
  themeObserver: MutationObserver;
}

interface ObservatoryRuntimeState {
  installed: boolean;
  generation: number;
  mount: MountedObservatory | null;
}

declare global {
  interface Window {
    __lunarObservatoryRuntime?: ObservatoryRuntimeState;
  }
}

function runtimeState(): ObservatoryRuntimeState {
  window.__lunarObservatoryRuntime ??= { installed: false, generation: 0, mount: null };
  return window.__lunarObservatoryRuntime;
}

function waitForAnimationFrames(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }

    let settled = false;
    const frameIds: number[] = [];
    const finish = () => {
      if (settled) return;
      settled = true;
      for (const frameId of frameIds) window.cancelAnimationFrame(frameId);
      resolve();
    };

    signal.addEventListener("abort", finish, { once: true });
    const requestFrame = window.requestAnimationFrame.bind(window);
    frameIds.push(requestFrame(() => {
      frameIds.push(requestFrame(finish));
    }));
  });
}

async function waitForFirstContentfulPaint(signal: AbortSignal): Promise<void> {
  if (signal.aborted || performance.getEntriesByName("first-contentful-paint", "paint").length > 0) return;

  const supportsPaintTiming =
    "PerformanceObserver" in window &&
    PerformanceObserver.supportedEntryTypes?.includes("paint");
  if (!supportsPaintTiming) {
    await waitForAnimationFrames(signal);
    return;
  }

  await new Promise<void>((resolve) => {
    let settled = false;
    let observer: PerformanceObserver | null = null;
    const timeoutId = window.setTimeout(finish, 1_500);

    function finish() {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      observer?.disconnect();
      resolve();
    }

    signal.addEventListener("abort", finish, { once: true });
    try {
      observer = new PerformanceObserver((list) => {
        if (list.getEntries().some((entry) => entry.name === "first-contentful-paint")) finish();
      });
      observer.observe({ type: "paint", buffered: true });
    } catch {
      observer?.disconnect();
      void waitForAnimationFrames(signal).then(finish);
    }
  });
}

function syncPoster(root: HTMLElement) {
  const theme = getResolvedObservatoryTheme();
  // JS resolves explicit preferences; these sources serve OS-light no-JS pages.

  const connection = Reflect.get(navigator, "connection") as { saveData?: boolean } | undefined;
  const prefersCompact =
    connection?.saveData === true ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
    window.matchMedia("(max-width: 720px)").matches;
  const images = root.querySelectorAll<HTMLImageElement>("[data-observatory-themed-visual]");
  for (const image of images) {
    const regularSource = theme === "light" ? image.dataset.lightSource : image.dataset.darkSource;
    const compactSource = theme === "light"
      ? image.dataset.lightCompactSource
      : image.dataset.darkCompactSource;
    const nextSource = prefersCompact ? compactSource ?? regularSource : regularSource;
    if (nextSource && image.getAttribute("src") !== nextSource) image.src = nextSource;
  }
  for (const source of root.querySelectorAll<HTMLSourceElement>("[data-observatory-portrait-source], [data-observatory-compact-source]")) {
    const nextSource = theme === "light" ? source.dataset.lightSource : source.dataset.darkSource;
    if (nextSource && source.getAttribute("srcset") !== nextSource) source.srcset = nextSource;
  }
  root.querySelectorAll<HTMLSourceElement>("[data-os-light-source]").forEach(source => { source.media = "not all"; });
  root.dataset.resolvedTheme = theme;
}

function syncThemeControl(root: HTMLElement) {
  const button = root.querySelector<HTMLButtonElement>("[data-observatory-theme-toggle]");
  if (!button) return;
  const theme = getResolvedObservatoryTheme();
  const currentLabel = theme === "dark" ? "夜色" : "晨光";
  const nextLabel = theme === "dark" ? "浅色" : "深色";
  button.setAttribute("aria-label", `当前为${currentLabel}主题，切换至${nextLabel}主题`);
  button.setAttribute("aria-pressed", String(theme === "light"));
  button.dataset.theme = theme;
  const label = button.querySelector<HTMLElement>("[data-theme-label]");
  if (label) label.textContent = currentLabel;
}

function installChapterBridge(root: HTMLElement, signal: AbortSignal) {
  const sections = Array.from(root.querySelectorAll<HTMLElement>("[data-observatory-chapter]"));
  if (sections.length === 0) return;

  let frameId = 0;
  const liveControllerOwnsChapterState = () => {
    return ["ready", "suspended", "degraded"].includes(root.dataset.renderState ?? "");
  };
  const sync = () => {
    frameId = 0;
    if (liveControllerOwnsChapterState()) return;
    const tops = sections.map(section => section.getBoundingClientRect().top);
    const readingLine = Math.min(window.innerHeight * 0.36, 360);
    let activeIndex = 0;
    for (let index = 0; index < sections.length; index += 1) {
      if (tops[index] <= readingLine) activeIndex = index;
      else break;
    }

    const documentHeight = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
    if (window.scrollY + window.innerHeight >= documentHeight - 2) activeIndex = sections.length - 1;
    // While the worker is preparing geometry, hold the nearest full caption.
    if (root.dataset.domMotion === "active") {
      activeIndex = Math.round(calculateAbsoluteScrollProgress(tops, 0));
      root.dispatchEvent(new CustomEvent("observatory:direct", { detail: activeIndex }));
    }
    const activeId = sections[activeIndex]?.dataset.observatoryChapter;
    if (!activeId) return;
    root.dataset.activeChapter = activeId;
    sections.forEach((section, index) => section.classList.toggle("is-active", index === activeIndex));
    root.dispatchEvent(new CustomEvent("observatory:chapterchange", { detail: { chapter: activeId, index: activeIndex } }));
  };
  const scheduleSync = () => {
    if (frameId) return;
    frameId = window.requestAnimationFrame(sync);
  };

  window.addEventListener("scroll", scheduleSync, { passive: true, signal });
  window.addEventListener("resize", scheduleSync, { passive: true, signal });
  window.addEventListener("hashchange", scheduleSync, { signal });
  signal.addEventListener("abort", () => window.cancelAnimationFrame(frameId), { once: true });
  sync();
}

function installThemeBridge(root: HTMLElement, signal: AbortSignal): MutationObserver {
  syncPoster(root);
  syncThemeControl(root);

  const lights = root.querySelector('.river-lights');
  if (lights) {
    const connection = Reflect.get(navigator, 'connection') as (EventTarget & { saveData?: boolean }) | undefined;
    const syncLights = () => lights.toggleAttribute('data-drifting', !document.hidden && !connection?.saveData);
    document.addEventListener('visibilitychange', syncLights, { signal });
    connection?.addEventListener?.('change', syncLights, { signal });
    syncLights();
  }

  const observer = new MutationObserver(() => {
    syncPoster(root);
    syncThemeControl(root);
  });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  const themeMedia = window.matchMedia("(prefers-color-scheme: light)");
  themeMedia.addEventListener(
    "change",
    () => {
      if (document.documentElement.dataset.theme) return;
      syncPoster(root);
      syncThemeControl(root);
    },
    { signal }
  );

  window.addEventListener(
    "observatory:theme-change",
    () => {
      syncPoster(root);
      syncThemeControl(root);
    },
    { signal }
  );
  window.matchMedia("(max-width: 720px)").addEventListener("change", () => syncPoster(root), { signal });

  return observer;
}

export function unmountObservatory() {
  const state = runtimeState();
  state.generation += 1;
  const current = state.mount;
  state.mount = null;
  if (!current) return;
  current.abortController.abort();
  current.themeObserver.disconnect();
  current.audio?.dispose();
  current.controller?.dispose();
}

export async function mountObservatory() {
  const root = document.querySelector<HTMLElement>(ROOT_SELECTOR);
  const state = runtimeState();
  if (!root) {
    unmountObservatory();
    return;
  }
  if (state.mount?.root === root) return;

  const scene = resolveRouteScene(location.pathname, location.search);
  if (scene) {
    root.dataset.sceneChapter = scene;
    const plate = root.querySelector<HTMLElement>('[data-route-landscape]');
    if (plate && plate.dataset.routeLandscape !== scene) {
      plate.dataset.routeLandscape = scene;
      plate.style.setProperty('--dusk', 'url("' + scenePlate(scene, 'dark') + '")');
      plate.style.setProperty('--dawn', 'url("' + scenePlate(scene, 'light') + '")');
    }
    const link = document.querySelector<HTMLAnchorElement>('[data-scene-return]');
    if (link) {
      link.href = homeChapterHref(location.pathname, location.search);
      const label = link.querySelector('span');
      if (label) label.textContent = cityStops[scene][0];
    }
  }
  const brand = document.querySelector<HTMLAnchorElement>('.site-nav .observatory-brand');
  if (brand && location.pathname !== '/') {
    const origin = document.querySelector<HTMLElement>('[data-return-book]')?.dataset.returnBook;
    brand.href = homeChapterHref(origin ?? location.pathname, location.search);
  }
  const current = state.mount;
  if (current?.controller && root.querySelector('[data-observatory-canvas]') === current.controller.canvas) {
    current.abortController.abort();
    current.themeObserver.disconnect();
    current.audio?.dispose();
    const abortController = new AbortController();
    current.controller.rebindRoot(root);
    state.mount = {
      root, abortController, controller: current.controller,
      audio: installAmbientAudio(root),
      themeObserver: installThemeBridge(root, abortController.signal)
    };
    installChapterBridge(root, abortController.signal);
    return;
  }

  unmountObservatory();
  const generation = ++state.generation;
  const abortController = new AbortController();
  const audio = installAmbientAudio(root);
  const themeObserver = installThemeBridge(root, abortController.signal);
  installChapterBridge(root, abortController.signal);

  const mounted: MountedObservatory = { root, abortController, audio, controller: null, themeObserver };
  state.mount = mounted;

  // A direct article visit must not import Three.js or allocate a GPU context.
  // A retained scene uses the rebind branch above and sleeps until a scene route returns.
  if (root.dataset.sceneDormant) return;

  const canvas = root.querySelector<HTMLCanvasElement>("[data-observatory-canvas]");
  if (!canvas) {
    root.dataset.renderState = "failed";
    root.dataset.renderReason = "canvas-missing";
    return;
  }

  root.dataset.renderState = "loading";
  try {
    const connection = Reflect.get(navigator, "connection") as { saveData?: boolean } | undefined;
    // Begin CPU preparation during the first paint. Do not request a context
    // or parse the renderer on the main thread until the page is visible.
    const canPrepare = "Worker" in window && "WebGL2RenderingContext" in window &&
      !connection?.saveData && document.documentElement.dataset.motion !== 'reduced' &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches;
    const prep = new AbortController();
    abortController.signal.addEventListener("abort", () => prep.abort(), { once: true });
    const city = canPrepare ? loadCity(prep.signal) : undefined;
    // A swap can abort this before the dynamic import resolves.
    void city?.catch(() => {});
    await waitForFirstContentfulPaint(abortController.signal);
    if (abortController.signal.aborted || state.generation !== generation || !root.isConnected || state.mount !== mounted) return;

    // Creating a WebGL context can itself be a long task on software-rendered or
    // constrained devices. Keep the whole capability decision outside first paint.
    const decision = decideObservatoryQuality(root, canvas);
    root.dataset.qualityTier = decision.profile.tier;
    root.dataset.renderReason = decision.reason;
    if (decision.profile.tier === "poster" || !decision.context) {
      prep.abort();
      root.dataset.renderState = "static";
      return;
    }

    const module = await import("./controller");
    if (state.generation !== generation || !root.isConnected || state.mount !== mounted) return;

    const controller = new module.ObservatoryController({
      root,
      canvas,
      context: decision.context,
      quality: decision.profile
    });
    mounted.controller = controller;
    await controller.initialize(city ?? loadCity(prep.signal));
  } catch {
    if (state.generation === generation && root.isConnected) {
      root.dataset.renderState = "failed";
      root.dataset.renderReason = "renderer-initialization-failed";
    }
  }
}

function remountForMotionPreference() {
  const root = document.querySelector<HTMLElement>(ROOT_SELECTOR);
  if (!root) return;
  unmountObservatory();
  void mountObservatory();
}

export function installObservatoryBootstrap() {
  const state = runtimeState();
  if (state.installed) {
    void mountObservatory();
    return;
  }
  state.installed = true;

  document.addEventListener("astro:page-load", () => void mountObservatory());
  document.addEventListener("astro:before-swap", event => {
    const next = (event as Event & { newDocument: Document }).newDocument;
    const current = runtimeState().mount;
    const nextRoot = next.querySelector<HTMLElement>(ROOT_SELECTOR);
    const connection = Reflect.get(navigator, 'connection') as { saveData?: boolean } | undefined;
    if (nextRoot?.querySelector('[data-observatory-chapter]') && current?.controller &&
        !matchMedia('(prefers-reduced-motion: reduce)').matches && !connection?.saveData) {
      // Astro restores history scroll before after-swap. The reading layout must
      // already have its live height, otherwise later scenes are clamped away.
      nextRoot.dataset.domMotion = 'active';
      nextRoot.querySelectorAll<HTMLElement>('.observatory-chapter-frame').forEach(frame => { frame.style.visibility = 'hidden'; });
    }
    if (nextRoot && current?.controller && ['ready', 'suspended', 'degraded'].includes(current.root.dataset.renderState ?? '')) {
      current.controller.pause();
    } else {
      // An initializing/failed/static renderer cannot be transferred. In particular,
      // never persist a canvas whose context teardown is about to invalidate it.
      current?.root.querySelector('[data-observatory-canvas]')?.removeAttribute('data-astro-transition-persist');
      unmountObservatory();
    }
  });
  document.addEventListener('astro:after-swap', () => void mountObservatory());
  window.addEventListener("pagehide", unmountObservatory);
  window.addEventListener("pageshow", () => void mountObservatory());
  window.matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", remountForMotionPreference);
  // Viewport and orientation changes must stay inside the resident controller.
  // Destroying and immediately recreating a WebGL context on the same canvas
  // can leave getContextAttributes() null, and was experienced as a full scene
  // refresh whenever a browser panel crossed this breakpoint. ResizeObserver
  // already coalesces the backing-store/projection update without rebuilding.
  document.addEventListener("observatory:remount", remountForMotionPreference);

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => void mountObservatory(), { once: true });
  } else {
    queueMicrotask(() => void mountObservatory());
  }
}
