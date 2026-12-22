import * as THREE from "three";
import { CanalLens } from "./canal-lens";
import { advanceCamera, calculateObservatoryAspectFraming, canalDrift, sampleObservatoryCameraRoute } from "./camera-director";
import { readingProgress } from "./composition";
import { createThreeObservatoryPalette, readObservatoryPalette } from "./palette";
import type { ThreeObservatoryPalette } from "./palette";
import type { CityData } from "./city-blueprint";
import { assembleCity, TSUKUYOMI_LANDMARKS } from "./tsukuyomi-world";
import type { ProceduralObservatoryWorld } from "./procedural-world";
import { getLowerQualityProfile } from "./quality-tier";
import {
  createLayoutMeasureState,
  consumePendingPointerSample,
  createRendererResizeState,
  queuePointerSample,
  resolveRuntimeActivity,
  resolveRendererViewport,
  shouldApplyDeferredQuality,
  shouldMeasureLayout,
  shouldResizeRenderer,
  shouldUpdateProjection,
  summarizeFrameDurations
} from "./render-scheduler";
import type { LayoutMeasureState, PointerSample, RendererResizeState } from "./render-scheduler";
import { calculateAbsoluteScrollProgress, interpolateObservatoryTimeline } from "./timeline";
import { OBSERVATORY_CHAPTERS } from './types';
import type {
  ObservatoryControllerOptions,
  ObservatoryQualityProfile,
  ObservatoryRenderState,
  ObservatoryTimelineState
} from "./types";

const PERFORMANCE_WARMUP_MS = 900;
const PERFORMANCE_SAMPLE_WINDOW_MS = 2_200;
const PERFORMANCE_MIN_SAMPLES = 18;
const RESIZE_SETTLE_MS = 110;
const QUALITY_SCROLL_SETTLE_MS = 240;
const DIAGNOSTIC_INTERVAL_MS = 1_000;
const DIAGNOSTIC_SAMPLE_LIMIT = 120;
const LIGHT_WORLD_EXPOSURE = 0.68;
const DARK_WORLD_EXPOSURE = .88;
const LIGHT_FOG_DENSITY_SCALE = 0.42;
const DARK_FOG_DENSITY_SCALE = 0.78;

function isLightWorldPalette(palette: ThreeObservatoryPalette) {
  const { r, g, b } = palette.fog;
  return r * 0.2126 + g * 0.7152 + b * 0.0722 > 0.45;
}

function resolveRendererExposure(palette: ThreeObservatoryPalette) {
  return isLightWorldPalette(palette) ? LIGHT_WORLD_EXPOSURE : DARK_WORLD_EXPOSURE;
}

function resolveFogDensityScale(palette: ThreeObservatoryPalette) {
  return isLightWorldPalette(palette) ? LIGHT_FOG_DENSITY_SCALE : DARK_FOG_DENSITY_SCALE;
}

function damp(current: number, target: number, lambda: number, deltaSeconds: number): number {
  return THREE.MathUtils.lerp(current, target, 1 - Math.exp(-lambda * deltaSeconds));
}

function clonePalette(palette: ThreeObservatoryPalette): ThreeObservatoryPalette {
  return {
    fog: palette.fog.clone(),
    signal: palette.signal.clone(),
    orbit: palette.orbit.clone(),
    afterlight: palette.afterlight.clone(),
    metal: palette.metal.clone(),
    particleBase: palette.particleBase.clone(),
    avatarHair: palette.avatarHair.clone(),
    avatarSkin: palette.avatarSkin.clone(),
    avatarUniform: palette.avatarUniform.clone(),
    avatarUniformSecondary: palette.avatarUniformSecondary.clone(),
    avatarEye: palette.avatarEye.clone(),
    avatarShoe: palette.avatarShoe.clone()
  };
}

export class ObservatoryController {
  root: HTMLElement;
  readonly canvas: HTMLCanvasElement;

  private readonly context: WebGL2RenderingContext;
  private readonly abortController = new AbortController();
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(42, 1, 0.2, 1800);
  private readonly initialPixelRatio = window.devicePixelRatio || 1;
  private readonly cameraLookAt = new THREE.Vector3();
  private readonly cameraTarget = new THREE.Vector3();
  private readonly pointer = new THREE.Vector2();
  private readonly pointerTarget = new THREE.Vector2();
  private motion = { position: 0, velocity: 0 };
  private lastComposition = NaN;
  private worldTime = 0;
  private readonly canvasBounds = { left: 0, top: 0, width: 1, height: 1 };
  private readonly frameSamples: number[] = [];
  private readonly diagnosticFrameSamples: number[] = [];
  private readonly layoutMeasureState: LayoutMeasureState = createLayoutMeasureState();
  private readonly resizeState: RendererResizeState = createRendererResizeState();

  private renderer: THREE.WebGLRenderer | null = null;
  private lens: CanalLens | null = null;
  private world: ProceduralObservatoryWorld | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private rootIntersectionObserver: IntersectionObserver | null = null;
  private themeObserver: MutationObserver | null = null;
  private themeMedia: MediaQueryList | null = null;
  private currentPalette: ThreeObservatoryPalette | null = null;
  private targetPalette: ThreeObservatoryPalette | null = null;
  private paletteDirty = false;
  private timelineState: ObservatoryTimelineState = interpolateObservatoryTimeline(0);
  private sectionCenters: number[] = [];
  private sections: HTMLElement[] = [];
  private quality: ObservatoryQualityProfile;
  private frameHandle = 0;
  private resizeFrameHandle = 0;
  private resizeSettleHandle = 0;
  private previousTimestamp = 0;
  private previousRenderTimestamp = 0;
  private lastProjectedFieldOfView = this.camera.fov;
  private performanceWarmupStartedAt = 0;
  private performanceWindowStartedAt = 0;
  private pendingQuality: ObservatoryQualityProfile | null = null;
  private exactScrollY = 0;
  private lastScrollEventAt = Number.NEGATIVE_INFINITY;
  private lastDiagnosticAt = 0;
  private activeChapterIndex = -1;
  private contextRestoreAttempts = 0;
  private initialized = false;
  private disposed = false;
  private paused = false;
  private documentVisible = !document.hidden;
  private rootVisible = true;
  private contextAvailable = true;
  private manualPauseRequested = false;
  private scrollDirty = true;
  private canvasBoundsDirty = true;
  private firstFramePresented = false;
  private snapCameraOnNextFrame = false;
  private pendingPointerSample: PointerSample | null = null;
  private fogDensityScale = 1;

  constructor(options: ObservatoryControllerOptions) {
    this.root = options.root;
    this.canvas = options.canvas;
    this.context = options.context;
    this.quality = { ...options.quality };
    if (this.fixedProgress !== undefined) {
      this.timelineState = interpolateObservatoryTimeline(this.fixedProgress);
      this.motion.position = this.fixedProgress;
    }
  }

  private get fixedProgress(): number | undefined {
    const index = OBSERVATORY_CHAPTERS.findIndex(chapter => chapter === this.root.dataset.sceneChapter);
    return index < 0 ? undefined : index;
  }

  /** Astro retains the canvas; only the page-owned DOM and layout observers change. */
  rebindRoot(root: HTMLElement) {
    const previous = this.root;
    for (const [key, value] of Object.entries(previous.dataset)) {
      if (value !== undefined && !['sceneChapter', 'sceneDormant', 'domMotion', 'activeChapter'].includes(key)) root.dataset[key] = value;
    }
    this.root = root;
    this.sections = [...root.querySelectorAll<HTMLElement>('[data-observatory-chapter]')];
    root.dataset.retained = 'true';
    this.activeChapterIndex = -1;
    this.pointerTarget.set(0, 0);
    this.lastComposition = NaN;
    this.pendingPointerSample = null;
    this.resizeObserver?.disconnect();
    this.resizeObserver?.observe(root);
    this.sections.forEach(section => this.resizeObserver?.observe(section));
    this.rootIntersectionObserver?.disconnect();
    if (root.dataset.sceneDormant) {
      this.resizeObserver?.disconnect();
      window.clearTimeout(this.resizeSettleHandle);
      window.cancelAnimationFrame(this.resizeFrameHandle);
      this.pause();
      return;
    }
    this.exactScrollY = this.sections.length ? window.scrollY : 0;
    this.rootIntersectionObserver?.observe(root);
    this.rootVisible = true;
    if (this.sections.length) this.updateLayout();
    this.updateScrollState();
    // Adjacent index pages continue the same shot. History and distant jumps
    // use the browser dissolve, with no fly-through of unrelated chapters.
    const distance = Math.abs(this.motion.position - this.timelineState.absoluteProgress);
    this.snapCameraOnNextFrame = !!previous.dataset.sceneDormant || distance > 1.15 || distance < .0001;
    this.synchronizeTheme(false);
    this.scheduleResize();
    this.resume();
  }

  async initialize(city: Promise<CityData>): Promise<void> {
    if (this.initialized || this.disposed) return;
    this.setRenderState("loading");

    try {
      const palette = createThreeObservatoryPalette(readObservatoryPalette(this.root));
      this.currentPalette = clonePalette(palette);
      this.targetPalette = clonePalette(palette);
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        context: this.context,
        alpha: true,
        antialias: true,
        depth: true,
        powerPreference: "high-performance",
        premultipliedAlpha: true,
        preserveDrawingBuffer: false,
        stencil: false
      });
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = resolveRendererExposure(palette);
      this.renderer.info.autoReset = false;
      this.renderer.setClearColor(palette.fog, 0);
      this.fogDensityScale = resolveFogDensityScale(palette);

      const initialRoute = sampleObservatoryCameraRoute(this.timelineState.routeProgress);
      this.camera.position.set(...initialRoute.position);
      this.cameraLookAt.set(...initialRoute.lookAt);
      this.camera.fov = this.timelineState.fieldOfView;
      this.camera.lookAt(this.cameraLookAt);

      this.scene.fog = new THREE.FogExp2(palette.fog, this.timelineState.fogDensity * this.fogDensityScale);
      const world = assembleCity(this.quality, palette, city);
      this.world = world;
      this.scene.add(this.world.group, ...this.world.lights);
      this.root.dataset.worldVersion = String(this.world.group.userData.worldVersion ?? "unknown");
      this.root.dataset.sceneGeneration = "1";
      this.root.dataset.canvasGeneration = "1";
      this.root.dataset.rendererExposure = this.renderer.toneMappingExposure.toFixed(2);
      this.root.dataset.fogDensityScale = this.fogDensityScale.toFixed(2);
      this.root.dataset.sceneId = String(this.world.group.userData.sceneId ?? this.world.group.name ?? "unknown");

      this.sections = Array.from(this.root.querySelectorAll<HTMLElement>("[data-observatory-chapter]"));
      if (this.sections.length && this.root.dataset.domMotion !== "active") {
        // Preserve a directly loaded chapter when switching from the in-flow poster to fixed frames.
        const anchor = this.sections.find(section => "#" + section.id === location.hash);
        const atAnchor = anchor && Math.abs(anchor.getBoundingClientRect().top) < 2;
        this.root.dataset.domMotion = "active";
        if (atAnchor) anchor.scrollIntoView({ behavior: "instant", block: "start" });
      }
      this.exactScrollY = window.scrollY;
      this.installListeners();
      this.updateLayout();
      this.shouldMeasureCurrentLayout();
      this.resize();

      this.updateScrollState();
      this.applyTimelineState(0, true);
      // Without the grading pass, the water reflection and canvas have
      // different output spaces. Prepare both before the first visible frame.
      if (this.lens) {
        await Promise.all([world.ready, this.lens.compile(this.renderer, this.scene, this.camera)]);
      } else {
        this.renderer.setRenderTarget(world.reflectionTarget);
        const reflection = this.renderer.compileAsync(this.scene, this.camera);
        this.renderer.setRenderTarget(null);
        await Promise.all([world.ready, reflection, this.renderer.compileAsync(this.scene, this.camera)]);
      }
      if (this.disposed) return;
      this.initialized = true;
      this.snapCameraOnNextFrame = true;
      this.synchronizeRuntimeActivity();
    } catch (error) {
      // Initialization may already have installed observers or started async
      // environment work. Use the same complete teardown path as navigation.
      this.dispose();
      this.fail(error);
      throw error;
    }
  }

  private releaseGpuResources(forceContextLoss: boolean) {
    this.world?.dispose();
    this.world = null;
    this.scene.clear();
    this.lens?.dispose();
    this.lens = null;
    if (!this.renderer) return;
    this.renderer.renderLists.dispose();
    this.renderer.dispose();
    if (forceContextLoss) this.renderer.forceContextLoss();
    this.renderer = null;
  }

  private installListeners() {
    const signal = this.abortController.signal;
    window.addEventListener("scroll", () => {
      if (this.fixedProgress !== undefined || this.root.dataset.sceneDormant) return;
      this.exactScrollY = window.scrollY;
      this.lastScrollEventAt = performance.now();
      this.scrollDirty = true;
      this.requestFrame();
    }, { passive: true, signal });
    window.addEventListener("resize", () => this.scheduleResize(), { passive: true, signal });

    document.addEventListener("visibilitychange", () => {
      const wasVisible = this.documentVisible;
      this.documentVisible = !document.hidden;
      if (!this.documentVisible) this.applyPendingQuality(performance.now(), true);
      else if (!wasVisible) {
        this.exactScrollY = window.scrollY;
        this.scrollDirty = true;
        this.snapCameraOnNextFrame = true;
      }
      this.synchronizeRuntimeActivity();
    }, { signal });

    this.canvas.addEventListener("webglcontextlost", (event) => this.handleContextLost(event), { signal });
    this.canvas.addEventListener("webglcontextrestored", () => this.handleContextRestored(), { signal });

    if (this.quality.pointerInteraction) {
      window.addEventListener("pointermove", (event) => this.handlePointerMove(event), { passive: true, signal });
      document.addEventListener("pointerleave", () => {
        this.pointerTarget.set(0, 0);
        this.pendingPointerSample = null;
      }, { signal });
    }

    this.resizeObserver = new ResizeObserver(() => {
      this.scheduleResize();
    });
    this.resizeObserver.observe(this.root);
    this.sections.forEach((section) => this.resizeObserver?.observe(section));

    if ("IntersectionObserver" in window) {
      this.rootIntersectionObserver = new IntersectionObserver((entries) => {
        const latest = entries.at(-1);
        if (!latest) return;
        const wasVisible = this.rootVisible;
        this.rootVisible = latest.isIntersecting;
        if (!this.rootVisible) this.applyPendingQuality(performance.now(), true);
        else if (!wasVisible) {
          this.exactScrollY = window.scrollY;
          this.scrollDirty = true;
          this.snapCameraOnNextFrame = true;
        }
        this.synchronizeRuntimeActivity();
      }, { root: null, rootMargin: "160px 0px", threshold: 0 });
      this.rootIntersectionObserver.observe(this.root);
    }

    this.themeObserver = new MutationObserver(() => this.synchronizeTheme(false));
    this.themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    this.themeMedia = window.matchMedia("(prefers-color-scheme: light)");
    this.themeMedia.addEventListener("change", () => this.synchronizeTheme(false), { signal });
  }

  private synchronizeTheme(immediate: boolean) {
    if (!this.currentPalette) return;
    try {
      const nextPalette = createThreeObservatoryPalette(readObservatoryPalette(this.root));
      this.targetPalette = clonePalette(nextPalette);
      if (immediate) {
        this.currentPalette = clonePalette(nextPalette);
        this.world?.setPalette(this.currentPalette);
        if (this.scene.fog instanceof THREE.FogExp2) this.scene.fog.color.copy(this.currentPalette.fog);
        this.renderer?.setClearColor(this.currentPalette.fog, 0);
        if (this.renderer) this.renderer.toneMappingExposure = resolveRendererExposure(this.currentPalette);
        this.fogDensityScale = resolveFogDensityScale(this.currentPalette);
        this.root.dataset.rendererExposure = resolveRendererExposure(this.currentPalette).toFixed(2);
        this.root.dataset.fogDensityScale = this.fogDensityScale.toFixed(2);
        this.paletteDirty = false;
      } else {
        // Theme changes are rare, discrete events. Applying the completed palette
        // once avoids recolouring and uploading the terrain vertex buffer every RAF.
        this.paletteDirty = true;
        this.requestFrame();
      }
    } catch {
      // Existing live colors remain valid if a transient theme token cannot be resolved.
    }
  }

  private updateLayout() {
    const scrollTop = this.exactScrollY;
    const bounds = this.sections.map((section) => section.getBoundingClientRect());
    this.sectionCenters = bounds.map((sectionBounds) => {
      return sectionBounds.top + scrollTop + window.innerHeight * 0.5;
    });
    this.scrollDirty = true;
  }

  private updateCanvasBounds() {
    const bounds = this.canvas.getBoundingClientRect();
    this.canvasBounds.left = bounds.left;
    this.canvasBounds.top = bounds.top;
    this.canvasBounds.width = Math.max(1, bounds.width);
    this.canvasBounds.height = Math.max(1, bounds.height);
    this.canvasBoundsDirty = false;
  }

  private scheduleResize() {
    if (this.root.dataset.sceneDormant) return;
    this.canvasBoundsDirty = true;
    window.clearTimeout(this.resizeSettleHandle);
    this.resizeSettleHandle = window.setTimeout(() => {
      this.resizeSettleHandle = 0;
      if (this.disposed || this.root.dataset.sceneDormant) return;
      window.cancelAnimationFrame(this.resizeFrameHandle);
      this.resizeFrameHandle = window.requestAnimationFrame(() => {
        this.resizeFrameHandle = 0;
        if (this.disposed) return;
        if (this.shouldMeasureCurrentLayout()) this.updateLayout();
        this.resize();
        this.requestFrame();
      });
    }, RESIZE_SETTLE_MS);
  }

  private shouldMeasureCurrentLayout() {
    return shouldMeasureLayout(this.layoutMeasureState, {
      rootWidth: this.root.clientWidth,
      rootHeight: this.root.scrollHeight,
      canvasWidth: this.canvas.clientWidth,
      canvasHeight: this.canvas.clientHeight,
      windowWidth: window.innerWidth,
      windowHeight: window.innerHeight,
      devicePixelRatio: window.devicePixelRatio,
    });
  }

  private updateScrollState() {
    if (this.fixedProgress !== undefined) {
      this.timelineState = interpolateObservatoryTimeline(this.fixedProgress);
      this.root.dataset.activeChapter = OBSERVATORY_CHAPTERS[this.fixedProgress];
      this.scrollDirty = false;
      return;
    }
    const scrollY = this.exactScrollY;
    const viewportCenter = scrollY + window.innerHeight * 0.5;
    const progress = calculateAbsoluteScrollProgress(this.sectionCenters, viewportCenter);
    this.timelineState = interpolateObservatoryTimeline(progress);
    this.scrollDirty = false;
    this.updateDebugState();
  }

  private setActiveChapter(index: number) {
    const bounded = Math.min(this.sections.length - 1, Math.max(0, index));
    if (bounded === this.activeChapterIndex || bounded < 0) return;
    this.activeChapterIndex = bounded;
    const activeSection = this.sections[bounded];
    const activeId = activeSection?.dataset.observatoryChapter;
    if (!activeId) return;
    this.root.dataset.activeChapter = activeId;
    this.sections.forEach((section, sectionIndex) => section.classList.toggle("is-active", sectionIndex === bounded));
    this.root.dispatchEvent(new CustomEvent("observatory:chapterchange", { detail: { chapter: activeId, index: bounded } }));
  }

  private handlePointerMove(event: PointerEvent) {
    if (this.fixedProgress !== undefined || this.root.dataset.sceneDormant) return;
    if (event.pointerType === "touch" || !this.quality.pointerInteraction) return;
    if (this.canvasBoundsDirty) this.updateCanvasBounds();
    const normalizedX = ((event.clientX - this.canvasBounds.left) / this.canvasBounds.width) * 2 - 1;
    const normalizedY = 1 - ((event.clientY - this.canvasBounds.top) / this.canvasBounds.height) * 2;
    this.pendingPointerSample = queuePointerSample(this.pendingPointerSample, {
      x: normalizedX,
      y: normalizedY,
      strength: 0.68
    });
  }

  private get pixelRatioLimit() {
    const budget = this.quality.tier === "enhanced" ? 5_300_000 : this.quality.tier === "standard" ? 3_200_000 : 1_900_000;
    return Math.min(this.quality.pixelRatioCap, Math.sqrt(budget / Math.max(1, this.canvas.clientWidth * this.canvas.clientHeight)));
  }

  private resize() {
    if (!this.renderer || this.disposed || this.root.dataset.sceneDormant) return;
    const viewport = resolveRendererViewport({
      canvasWidth: this.canvas.clientWidth,
      canvasHeight: this.canvas.clientHeight,
      windowWidth: window.innerWidth,
      windowHeight: window.innerHeight,
      // Supersample the fine lattice and sloping roof silhouettes even on a 1× display.
      devicePixelRatio: Math.max(window.devicePixelRatio, this.quality.tier === "enhanced" ? 1.5 : this.quality.tier === "standard" ? 1.25 : 1),
      pixelRatioCap: this.pixelRatioLimit
    });
    if (!shouldResizeRenderer(this.resizeState, viewport)) {
      this.updateCanvasBounds();
      return;
    }
    this.renderer.setPixelRatio(viewport.pixelRatio);
    this.renderer.setSize(viewport.width, viewport.height, false);
    if (this.quality.postProcessing && this.context.getExtension("EXT_color_buffer_float")) {
      this.lens ??= new CanalLens();
      this.lens.resize(this.canvas.width, this.canvas.height);
    }
    this.camera.aspect = viewport.width / viewport.height;
    this.camera.updateProjectionMatrix();
    this.lastProjectedFieldOfView = this.camera.fov;
    this.updateCanvasBounds();
  }

  private applyTimelineState(deltaSeconds: number, snap: boolean) {
    const destination = this.timelineState.absoluteProgress;
    this.motion = snap ? { position: destination, velocity: 0 } : advanceCamera(this.motion, destination, deltaSeconds);
    const progress = this.motion.position;
    const state = interpolateObservatoryTimeline(progress);
    this.setDebugValue("cameraProgress", progress.toFixed(5));
    if (this.sections.length) {
      const caption = readingProgress(progress, this.motion.velocity, snap ? NaN : this.lastComposition, deltaSeconds);
      if (caption !== this.lastComposition) {
        this.lastComposition = caption;
        this.setActiveChapter(Math.round(caption));
        this.root.dispatchEvent(new CustomEvent("observatory:direct", { detail: caption }));
      }
    }
    const route = sampleObservatoryCameraRoute(state.routeProgress);
    const framing = calculateObservatoryAspectFraming(this.camera.aspect);
    const portrait = THREE.MathUtils.clamp((1.05 - this.camera.aspect) / .6, 0, 1);
    const stationIndex = Math.min(5, Math.floor(state.absoluteProgress));
    const nextStation = Math.min(5, stationIndex + 1);
    const blend = state.absoluteProgress - stationIndex;
    const landmarkX = THREE.MathUtils.lerp(TSUKUYOMI_LANDMARKS[stationIndex][0], TSUKUYOMI_LANDMARKS[nextStation][0], blend);
    const parallax = this.quality.pointerInteraction && this.fixedProgress === undefined ? 0.75 : 0;
    const drift = canalDrift(this.sections.length ? this.worldTime : 0, this.motion.velocity, portrait);
    this.cameraTarget.set(
      route.position[0] + this.pointer.x * parallax + drift.x,
      route.position[1] + this.pointer.y * parallax * 0.42 + drift.y,
      route.position[2] + drift.z
    );
    this.camera.position.copy(this.cameraTarget);
    const lookTarget = [
      THREE.MathUtils.lerp(route.lookAt[0], landmarkX, portrait * .19) + this.pointer.x * parallax * 0.68 + drift.x * .34,
      route.lookAt[1] + this.pointer.y * parallax * 0.32 + drift.y * .44,
      route.lookAt[2]
    ] as const;
    this.cameraLookAt.set(...lookTarget);
    // Native page zoom scales the DOM and also magnifies the rendered world.
    const pageZoom = THREE.MathUtils.clamp(window.devicePixelRatio / this.initialPixelRatio, .5, 3);
    const baseFov = state.fieldOfView + framing.verticalOffset * 5 + portrait * 19;
    const zoomFov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(baseFov) / 2) / pageZoom));
    const nextFov = snap ? zoomFov : damp(this.camera.fov, zoomFov, 9, deltaSeconds);
    this.camera.fov = nextFov;
    if (shouldUpdateProjection(this.lastProjectedFieldOfView, nextFov)) {
      this.camera.updateProjectionMatrix();
      this.lastProjectedFieldOfView = nextFov;
    }
    this.camera.lookAt(this.cameraLookAt);
    this.camera.rotateZ(state.cameraRoll + this.pointer.x * parallax * .005 + drift.roll);

    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.density = damp(this.scene.fog.density, state.fogDensity * this.fogDensityScale, 3.5, deltaSeconds);
    }
    return state;
  }

  private requestFrame() {
    if (this.initialized && !this.paused && !this.disposed && !this.frameHandle) this.startLoop();
  }

  private applyPendingPalette() {
    if (!this.paletteDirty || !this.targetPalette) return;
    this.currentPalette = clonePalette(this.targetPalette);
    this.world?.setPalette(this.currentPalette);
    if (this.scene.fog instanceof THREE.FogExp2) this.scene.fog.color.copy(this.currentPalette.fog);
    this.renderer?.setClearColor(this.currentPalette.fog, 0);
    if (this.renderer) this.renderer.toneMappingExposure = resolveRendererExposure(this.currentPalette);
    this.fogDensityScale = resolveFogDensityScale(this.currentPalette);
    this.root.dataset.rendererExposure = resolveRendererExposure(this.currentPalette).toFixed(2);
    this.root.dataset.fogDensityScale = this.fogDensityScale.toFixed(2);
    this.paletteDirty = false;
  }

  private renderFrame(timestamp: number) {
    if (!this.renderer || !this.world || this.disposed || this.paused) return;
    // Once a section shot settles only the water and ambience keep moving.
    // Do not count intentional pacing as missed frames for quality selection.
    const settled = this.fixedProgress !== undefined && !this.snapCameraOnNextFrame &&
      this.motion.position === this.timelineState.absoluteProgress && !this.scrollDirty;
    const minimumFrameDuration = 1_000 / (settled ? 30 : this.quality.frameRateCap);
    if (timestamp - this.previousRenderTimestamp < minimumFrameDuration - 1) {
      this.frameHandle = window.requestAnimationFrame((next) => this.renderFrame(next));
      return;
    }

    const rawDelta = this.previousTimestamp === 0 ? 16.7 : timestamp - this.previousTimestamp;
    const deltaSeconds = Math.min(0.05, Math.max(0.001, rawDelta / 1_000));
    this.previousTimestamp = timestamp;
    this.previousRenderTimestamp = timestamp;
    const pointerSample = consumePendingPointerSample(this.pendingPointerSample);
    this.pendingPointerSample = null;
    if (pointerSample && this.quality.pointerInteraction) {
      this.pointerTarget.set(pointerSample.x * 0.5, pointerSample.y * 0.5);
    }
    this.pointer.lerp(this.pointerTarget, 1 - Math.exp(-6 * deltaSeconds));
    if (this.scrollDirty) this.updateScrollState();
    this.applyPendingQuality(timestamp, false);
    const state = this.applyTimelineState(deltaSeconds, this.snapCameraOnNextFrame);
    this.snapCameraOnNextFrame = false;
    this.applyPendingPalette();

    this.worldTime += deltaSeconds;
    this.world.update(state, this.worldTime, deltaSeconds);
    this.renderer.info.reset();
    if (this.lens && this.currentPalette) this.lens.render(this.renderer, this.scene, this.camera, isLightWorldPalette(this.currentPalette));
    else this.renderer.render(this.scene, this.camera);

    if (!this.firstFramePresented) {
      this.firstFramePresented = true;
      this.root.dataset.firstFrameMs = performance.now().toFixed(0);
      this.setRenderState("ready");
    }

    if (!settled) this.collectPerformanceSample(rawDelta, timestamp);
    this.updateDiagnostics(rawDelta, timestamp);
    this.frameHandle = window.requestAnimationFrame((next) => this.renderFrame(next));
  }

  private applyPendingQuality(timestamp: number, force: boolean) {
    if (!this.pendingQuality || !this.world || !this.contextAvailable) return;
    const safe = force || shouldApplyDeferredQuality({
      hasPendingProfile: true,
      scrollDirty: this.scrollDirty,
      documentVisible: this.documentVisible,
      rootVisible: this.rootVisible,
      timestamp,
      lastScrollEventAt: this.lastScrollEventAt,
      settleDurationMs: QUALITY_SCROLL_SETTLE_MS,
    });
    if (!safe) return;

    const next = this.pendingQuality;
    this.pendingQuality = null;
    this.quality = next;
    this.root.dataset.qualityTier = next.tier;
    this.world.setQuality(next);
    // This transition is deferred until scroll settles; apply the new DPR cap
    // here so a GPU downgrade actually reduces the pixel workload.
    this.resize();
    if (!next.postProcessing) {
      this.lens?.dispose();
      this.lens = null;
    }
    this.performanceWarmupStartedAt = 0;
    this.performanceWindowStartedAt = 0;
    this.frameSamples.length = 0;
    this.updateDebugState();
  }

  private updateDiagnostics(frameDuration: number, timestamp: number) {
    this.diagnosticFrameSamples.push(frameDuration);
    if (this.diagnosticFrameSamples.length > DIAGNOSTIC_SAMPLE_LIMIT) this.diagnosticFrameSamples.shift();
    if (timestamp - this.lastDiagnosticAt < DIAGNOSTIC_INTERVAL_MS) return;
    this.lastDiagnosticAt = timestamp;
    const summary = summarizeFrameDurations(this.diagnosticFrameSamples);
    const renderInfo = this.renderer?.info.render;
    if (summary) {
      this.root.dataset.frameMedianMs = summary.median.toFixed(1);
      this.root.dataset.frameP95Ms = summary.p95.toFixed(1);
      this.root.dataset.frameSampleCount = String(this.diagnosticFrameSamples.length);
    }
    if (renderInfo) {
      this.root.dataset.rendererCalls = String(renderInfo.calls);
      this.root.dataset.rendererTriangles = String(renderInfo.triangles);
      this.root.dataset.rendererPoints = String(renderInfo.points);
      this.root.dataset.rendererLines = String(renderInfo.lines);
    }
    if (this.renderer) {
      this.root.dataset.rendererGeometries = String(this.renderer.info.memory.geometries);
      this.root.dataset.rendererTextures = String(this.renderer.info.memory.textures);
      this.root.dataset.rendererDpr = this.renderer.getPixelRatio().toFixed(2);
      this.root.dataset.canvasBuffer = `${this.canvas.width}x${this.canvas.height}`;
    }
    const environmentStatus = (this.world as ProceduralObservatoryWorld & { environmentStatus?: string } | null)
      ?.environmentStatus;
    if (environmentStatus) this.root.dataset.environmentStatus = environmentStatus;
    const weather = this.world?.group.userData.weather;
    if (weather) {
      this.root.dataset.weatherRain = weather.rain.toFixed(3);
      this.root.dataset.weatherFestival = weather.festival.toFixed(3);
      this.root.dataset.weatherWind = weather.wind.toFixed(3);
    }
  }

  private collectPerformanceSample(frameDuration: number, timestamp: number) {
    if ((this.quality.tier === "low" && this.quality.frameRateCap <= 30) || this.pendingQuality) return;
    if (this.performanceWarmupStartedAt === 0) {
      this.performanceWarmupStartedAt = timestamp;
      return;
    }
    if (timestamp - this.performanceWarmupStartedAt < PERFORMANCE_WARMUP_MS) return;
    if (this.performanceWindowStartedAt === 0) this.performanceWindowStartedAt = timestamp;
    this.frameSamples.push(frameDuration);
    if (
      timestamp - this.performanceWindowStartedAt < PERFORMANCE_SAMPLE_WINDOW_MS ||
      this.frameSamples.length < PERFORMANCE_MIN_SAMPLES
    ) return;

    const sorted = [...this.frameSamples].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    this.frameSamples.length = 0;
    this.performanceWindowStartedAt = timestamp;
    if (median <= 24) return;

    const lowerProfile = getLowerQualityProfile(this.quality.tier);
    if (lowerProfile.tier === this.quality.tier && lowerProfile.frameRateCap === this.quality.frameRateCap) return;
    this.pendingQuality = lowerProfile;
    this.updateDebugState();
  }

  private startLoop() {
    if (this.disposed || this.paused || this.frameHandle) return;
    this.previousTimestamp = 0;
    this.previousRenderTimestamp = 0;
    this.performanceWarmupStartedAt = 0;
    this.performanceWindowStartedAt = 0;
    this.frameSamples.length = 0;
    this.frameHandle = window.requestAnimationFrame((timestamp) => this.renderFrame(timestamp));
    this.updateDebugState();
  }

  private stopLoop() {
    window.cancelAnimationFrame(this.frameHandle);
    this.frameHandle = 0;
    this.updateDebugState();
  }

  private synchronizeRuntimeActivity() {
    if (!this.initialized && !this.disposed) return;
    const activity = resolveRuntimeActivity({
      disposed: this.disposed,
      documentVisible: this.documentVisible,
      rootVisible: this.rootVisible,
      contextAvailable: this.contextAvailable,
      manualPauseRequested: this.manualPauseRequested,
    });
    this.paused = !activity.shouldRun;
    if (activity.shouldRun) {
      if (this.firstFramePresented) this.setRenderState("ready");
      this.startLoop();
    } else {
      this.stopLoop();
      if (this.firstFramePresented && this.contextAvailable && !this.disposed) this.setRenderState("suspended");
    }
    this.updateDebugState(activity.visibility);
  }

  private setDebugValue(key: string, value: string) {
    if (this.root.dataset[key] !== value) this.root.dataset[key] = value;
  }

  private updateDebugState(visibility?: ReturnType<typeof resolveRuntimeActivity>["visibility"]) {
    const activity = visibility
      ? { visibility, shouldRun: !this.paused }
      : resolveRuntimeActivity({
          disposed: this.disposed,
          documentVisible: this.documentVisible,
          rootVisible: this.rootVisible,
          contextAvailable: this.contextAvailable,
          manualPauseRequested: this.manualPauseRequested,
        });
    this.setDebugValue("runtimeVisibility", activity.visibility);
    this.setDebugValue("animationActive", String(activity.shouldRun && this.frameHandle !== 0));
    this.setDebugValue("rafState", activity.shouldRun && this.frameHandle !== 0 ? "running" : "paused");
    this.setDebugValue("scrollScheduler", this.scrollDirty ? "dirty" : "clean");
    this.setDebugValue("qualityTransition", this.pendingQuality ? `pending-${this.pendingQuality.tier}` : "settled");
  }

  pause() {
    if (this.disposed || this.manualPauseRequested) return;
    this.manualPauseRequested = true;
    this.applyPendingQuality(performance.now(), true);
    this.synchronizeRuntimeActivity();
  }

  resume() {
    if (this.disposed || !this.manualPauseRequested) return;
    this.manualPauseRequested = false;
    this.synchronizeRuntimeActivity();
  }

  private handleContextLost(event: Event) {
    event.preventDefault();
    this.contextAvailable = false;
    this.synchronizeRuntimeActivity();
    this.setRenderState("failed", "webgl-context-lost");
  }

  private handleContextRestored() {
    if (this.disposed || this.contextRestoreAttempts >= 1) return;
    this.contextRestoreAttempts += 1;
    this.setRenderState("loading", "webgl-context-restoring");
    this.firstFramePresented = false;
    this.contextAvailable = true;
    this.resize();
    this.synchronizeRuntimeActivity();
  }

  private setRenderState(state: ObservatoryRenderState, reason?: string) {
    this.root.dataset.renderState = state;
    if (reason) this.root.dataset.renderReason = reason;
    else delete this.root.dataset.renderReason;
  }

  private fail(error: unknown) {
    this.setRenderState("failed", error instanceof Error ? error.name : "initialization-error");
    this.stopLoop();
    // This contains no private data; it provides actionable local diagnostics while Poster/DOM remain usable.
    console.warn("[Lunar Observatory] Realtime scene unavailable; static presentation retained.", error);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.stopLoop();
    window.clearTimeout(this.resizeSettleHandle);
    this.resizeSettleHandle = 0;
    window.cancelAnimationFrame(this.resizeFrameHandle);
    this.resizeFrameHandle = 0;
    this.abortController.abort();
    this.resizeObserver?.disconnect();
    this.rootIntersectionObserver?.disconnect();
    this.themeObserver?.disconnect();
    this.resizeObserver = null;
    this.rootIntersectionObserver = null;
    this.themeObserver = null;
    this.themeMedia = null;
    // A live canvas can be reused after a motion preference change or bfcache restore.
    // Forcing a loss there would also invalidate the next renderer's context.
    this.releaseGpuResources(!this.canvas.isConnected);
    this.pendingQuality = null;
    this.pendingPointerSample = null;
    this.currentPalette = null;
    this.targetPalette = null;
    this.sections = [];
    this.sectionCenters = [];
    this.frameSamples.length = 0;
    this.diagnosticFrameSamples.length = 0;
    this.updateDebugState("disposed");
    this.setRenderState("static", "disposed");
  }
}
