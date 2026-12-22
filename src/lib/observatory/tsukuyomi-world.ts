import { createPetalDrift, createSkiffWakes, skiffPose } from "./canal-motion";
import * as THREE from "three";
import { packStreet, streetGeometry } from "./district-batch";
import { bakeCity, type CityData } from "./city-blueprint";
import { createRiverLanterns, riverCurrent } from "./river-lanterns";
import { createQuayLightMap, dressCitySurfaces } from "./city-surfaces";
import { createWeatherTexture, skyFragment, canalFragment } from "./canal-shaders";
import { Reflector } from "three/addons/objects/Reflector.js";
import { createSkyKoi } from "./sky-koi";
import { sampleObservatoryCameraRoute } from "./camera-director";
import { createCityAtmosphere } from "./city-atmosphere";
import type { ThreeObservatoryPalette } from "./palette";
import type { ProceduralObservatoryWorld } from "./procedural-world";
import type { ObservatoryQualityProfile } from "./types";

export const TSUKUYOMI_LANDMARKS = [
  [6, 9, -25], [27, 8, -76], [5, 4, -161],
  [-29, 15, -250], [-25, 8, -312], [8, 9, -400],
] as const;



/** A real persistent city: curved roofs, canals, bridges, lanterns and living light fish. */
export function createTsukuyomiWorld(quality: ObservatoryQualityProfile, palette: ThreeObservatoryPalette): ProceduralObservatoryWorld {
  return assembleCity(quality, palette, bakeCity());
}

export function assembleCity(quality: ObservatoryQualityProfile, palette: ThreeObservatoryPalette, data: CityData | Promise<CityData>): ProceduralObservatoryWorld & { reflectionTarget: THREE.WebGLRenderTarget } {
  const group = new THREE.Group();
  group.name = "TsukuyomiLanternCity";
  group.userData = { worldVersion: 15, sceneId: "tsukuyomi-water-city-v15", world: "月読 · Lanterns on the water",
    fixedWorldCoordinates: true, sceneLifetime: "persistent", livePlateDependency: false, coordinateSpan: 459,
    visualSource: "original-realtime-tsukuyomi-fan-interpretation" };
  const geometries = new Set<THREE.BufferGeometry>(), materials = new Set<THREE.Material>(), textures = new Set<THREE.Texture>();
  const time = { value: 0 }, day = { value: 0 }, fogColor = { value: new THREE.Color(0x292740).convertLinearToSRGB() };
  const noiseMap = createWeatherTexture();
  textures.add(noiseMap);
  const weatherCloud = { value: 0 }, distantLightning = { value: 0 };
  const standard = (color: number, roughness = .75, emissive = 0x000000, intensity = 0) => {
    const m = new THREE.MeshStandardMaterial({ color, roughness, metalness: .06, emissive, emissiveIntensity: intensity });
    materials.add(m); return m;
  };
  const timber = standard(0x593036), lacquer = standard(0xc8321b, .36, 0x8a1f0b, .14);
  const roof = standard(0x20344e, .64, 0x163749, .16), trim = standard(0x69939a, .48, 0x22545d, .18);
  const plaster = standard(0xc18f95, .95), stone = standard(0x41435d, .9), brass = standard(0xefac4e, .29);
  const paper = new THREE.MeshBasicMaterial({ color: 0xffd0a0, toneMapped: false });
  const gateLight = new THREE.MeshBasicMaterial({ color: 0xffdfa1, toneMapped: false });
  [paper, gateLight].forEach(m => materials.add(m));

  const lanternPixels = new Uint8Array(32 * 64 * 4);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 32; x++) {
    const v = y / 63, roundness = Math.sin(v * Math.PI) ** .45;
    const rib = .94 + .06 * Math.cos(x / 32 * Math.PI * 16);
    const i = (y * 32 + x) * 4;
    lanternPixels.set([255 * rib, (143 + roundness * 91) * rib, (79 + roundness * 90) * rib, 255], i);
  }
  const lanternTexture = new THREE.DataTexture(lanternPixels, 32, 64);
  lanternTexture.colorSpace = THREE.SRGBColorSpace; lanternTexture.needsUpdate = true;
  lanternTexture.magFilter = THREE.LinearFilter; textures.add(lanternTexture);
  const lanternPaper = new THREE.MeshBasicMaterial({ map: lanternTexture, toneMapped: false }); materials.add(lanternPaper);

  const quay = createQuayLightMap(new Uint8Array(0));
  textures.add(quay.texture);
  dressCitySurfaces({ timber, lacquer, tile: roof, plaster, stone, brass, shoji: paper, lantern: lanternPaper },
    noiseMap, day, fogColor, quay.texture);
  const add = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material,
    x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, rz);
    geometries.add(geometry); parent.add(mesh); return mesh;
  };
  // Japanese typography on small, independently authored digital shop signs.
  const signTexture = (text: string, color: string) => {
    if (typeof document === "undefined") return new THREE.DataTexture(new Uint8Array([255,255,255,255]), 1, 1);
    const canvas = document.createElement("canvas"); canvas.width = 128; canvas.height = 384;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#201527"; ctx.fillRect(0, 0, 128, 384);
    ctx.strokeStyle = color; ctx.lineWidth = 4; ctx.strokeRect(6, 6, 116, 372);
    ctx.fillStyle = color; ctx.shadowColor = color; ctx.shadowBlur = 8;
    ctx.strokeRect(13, 13, 102, 358);
    ctx.font = "78px 'Yu Mincho', 'Noto Serif JP', serif"; ctx.textAlign = "center";
    [...text].forEach((letter, i) => ctx.fillText(letter, 64, 154 + i * 131));
    for(const y of [45,339]){ctx.beginPath();ctx.arc(64,y,7,0,Math.PI*2);ctx.fill();}
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; textures.add(texture); return texture;
  };
  const signMaterials = ["月読", "夢見", "花宵", "音楽"].map((text, i) => {
    const map = signTexture(text, i === 0 ? "#ffdc8d" : i % 2 ? "#ff9bca" : "#98fff0"); textures.add(map);
    const mat = new THREE.MeshBasicMaterial({ map, toneMapped: false }); materials.add(mat); return mat;
  });
  const marketCanvas = standard(0xf4c8a4,.94);
  marketCanvas.side = THREE.DoubleSide;
  marketCanvas.onBeforeCompile = shader => {
    shader.uniforms.uMarketTime = time;
    shader.uniforms.uNoise = {value:noiseMap};
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>
      uniform float uMarketTime; varying vec2 vCloth;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
      vCloth=uv;
      transformed.z+=sin(uMarketTime*1.18+position.x*2.+position.z)*.09*(1.-smoothstep(0.,.29,uv.y));`);
    shader.fragmentShader=shader.fragmentShader.replace("#include <common>",`#include <common>
      uniform sampler2D uNoise;varying vec2 vCloth;`)
      .replace("#include <color_fragment>",`#include <color_fragment>
        float edge=abs(fract(vCloth.x*8.)-.5);
        float border=abs(vCloth.y-.053);
        float weave=texture2D(uNoise,vCloth*vec2(1.96,1.27)).r;
        vec3 dye=mix(vec3(.24,.026,.067),vec3(.82,.327,.189),smoothstep(.38,.44,edge));
        float rim=1.-smoothstep(.008,.016,border);
        dye=mix(dye,vec3(.90,.548,.23),rim);
        diffuseColor.rgb*=dye*(.82+.33*weave);
      `);
  };
  const [moon, dream, flowers, music] = signMaterials;
  const finishes = { timber, lacquer, roof, trim, plaster, stone, brass, paper, gateLight,
    lanternPaper, marketCanvas, moon, dream, flowers, music };
  const districts = Array.from({length: 6}, (_, section) => {
    const district = new THREE.Group();
    district.name = 'TsukuyomiDistrict' + section;
    district.position.z = -section * 72;
    district.userData.chapter = section;
    group.add(district);
    return district;
  });
  const skyline = new THREE.Group();
  skyline.name = 'CanalSkyline';
  group.add(skyline);
  const streets: { mesh: THREE.Mesh; trim: ReturnType<typeof streetGeometry>['trim']; structural: boolean }[] = [];
  const atmosphere = createCityAtmosphere(quality.tier === "low");
  group.add(atmosphere.group);
  const canopyGeometry = new THREE.BufferGeometry();
  geometries.add(canopyGeometry);
  const canopyMaterial = new THREE.ShaderMaterial({ transparent: true, depthWrite: true,
    uniforms: { uCityFog: fogColor, uTime: time, uWind: atmosphere.uniforms.uWind, uScale: { value: 1050 } },
    vertexShader: `uniform float uTime,uScale,uWind;attribute vec3 color;attribute float aSize;varying vec3 vColor;varying float vFog;
      void main(){vec3 p=position;
      float gust=sin(uTime*.71+p.z*.06)+.32*sin(uTime*1.52+p.x*.7);
      p.x+=gust*(.12+.13*uWind)*smoothstep(2.,12.,p.y);p.z+=cos(uTime*.4+p.x*.3)*.1;
      vec4 mv=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*mv;
      gl_PointSize=clamp(aSize*uScale/max(1.,-mv.z),1.,64.);vColor=color;
      vFog=max(1.-exp(-length(mv.xyz)*.0038),smoothstep(178.,284.,-mv.z));}`,
    fragmentShader: `varying vec3 vColor;varying float vFog;uniform vec3 uCityFog;
      void main(){vec2 p=gl_PointCoord-.5;float r=length(p);float edge=.38+.078*cos(atan(p.y,p.x)*5.+vColor.g*17.);
      float a=1.-smoothstep(edge-max(fwidth(r),.04),edge,r);
      if(a<.015)discard;
      vec3 c=vColor*(1.-p.y*.22)+vec3(.11,.077,.052)*exp(-r*15.);
      gl_FragColor=vec4(mix(sRGBTransferEOTF(vec4(c,1.)).rgb,uCityFog,vFog),a*(1.-smoothstep(.6,1.,vFog)));
      #include <colorspace_fragment>
      }`,
  }); materials.add(canopyMaterial);
  const blossoms = new THREE.Points(canopyGeometry, canopyMaterial); blossoms.name = "SakuraCanopies"; group.add(blossoms);
  // Match the world-space branch width at any DPR, including the reflection pass.
  const viewport = new THREE.Vector4();
  blossoms.onBeforeRender = (renderer, _scene, camera) => {
    const height = renderer.getCurrentViewport(viewport).w;
    canopyMaterial.uniforms.uScale.value = height * camera.projectionMatrix.elements[5] * .5;
  };
  // Bake one local prototype for the whole fleet. The boats share two draws and
  // stay between the outer torii braces and the inner edge of the stone piers.
  const boats = Array.from({ length: 12 }, () => new THREE.Object3D());
  const wakes = createSkiffWakes(boats.length, time, day);
  group.add(wakes);
  geometries.add(wakes.geometry);
  materials.add(wakes.material);
  const boatInstances: THREE.InstancedMesh[] = [];
  {
    const boat = new THREE.Group();
    // Rounded skiff with raised bow and stern, gunwales and a silk canopy.
    const hull=new THREE.SphereGeometry(1,24,12,0,Math.PI*2,Math.PI*.5,Math.PI*.5);
    const hullPoints=hull.getAttribute("position");
    for(let j=0;j<hullPoints.count;j++){
      const x=hullPoints.getX(j),y=hullPoints.getY(j),z=hullPoints.getZ(j);
      hullPoints.setXYZ(j,x*.94,y*.75+.54*z**4,z*3.25);
    }
    hull.computeVertexNormals();
    add(boat,hull,timber);
    for (const side of [-1,1]) {
      const rim = Array.from({length:25},(_,j)=>{
        const a=j/24*Math.PI;
        return new THREE.Vector3(side*.925*Math.sin(a),.54*Math.cos(a)**4,3.25*Math.cos(a));
      });
      add(boat,new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rim),25,.075,6),brass);
      for(const z of [-.95,.95])add(boat,new THREE.CylinderGeometry(.045,.045,1.68,10),timber,side*.68,.77,z);
    }
    add(boat,new THREE.CylinderGeometry(.92,.92,2.88,16,1,true,-Math.PI*.39,Math.PI*.78),
      timber,0,1.16,0,-Math.PI*.5);
    add(boat,new THREE.SphereGeometry(.355,12,8),lanternPaper,0,.96,1.1).scale.y=1.4;
    for (const sign of [-1,1]) add(boat,new THREE.CylinderGeometry(.192,.192,.11,12),timber,0,.96+sign*.49,1.1);
    boat.updateMatrixWorld(true);
    const parts = new Map<THREE.Material, THREE.Mesh[]>();
    for (const part of boat.children) {
      if (!(part instanceof THREE.Mesh)) continue;
      const material = part.material === lanternPaper ? lanternPaper : timber;
      const list = parts.get(material) ?? [];
      list.push(part);
      parts.set(material, list);
    }
    parts.forEach((meshes,material) => {
      const { geometry } = streetGeometry(packStreet(meshes, 0));
      geometries.add(geometry);
      const instances = new THREE.InstancedMesh(geometry, material, boats.length);
      instances.name = "LanternBoats";
      instances.frustumCulled = false;
      boatInstances.push(instances);
      group.add(instances);
    });
    boat.children.forEach(part => {
      if (part instanceof THREE.Mesh && geometries.delete(part.geometry)) part.geometry.dispose();
    });

  }
  const skyMaterial = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, toneMapped: false,
    uniforms: { uTime: time, uDay: day, uCloud: weatherCloud, uLightning: distantLightning, uNoise: { value: noiseMap } },
    vertexShader: `varying vec3 vDirection; void main(){
      vDirection=(modelMatrix*vec4(position,1.)).xyz-cameraPosition;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: skyFragment
  });
  materials.add(skyMaterial);
  const sky = add(group, new THREE.SphereGeometry(780, 32, 24), skyMaterial, 0, 0, -200); sky.renderOrder = -10; sky.frustumCulled = false;

  // Actual planar reflection, intentionally softly rippled rather than a second decorative image.
  const waterGeometry = new THREE.PlaneGeometry(6800, 6800); geometries.add(waterGeometry);
  const water = new Reflector(waterGeometry, { textureWidth: quality.tier === "low" ? 384 : 768,
    textureHeight: quality.tier === "low" ? 384 : 768, clipBias: .003, multisample: 0,
    shader: {
      name: "TsukuyomiCanal", uniforms: { color: { value: new THREE.Color(0x172437) }, tDiffuse: { value: null }, textureMatrix: { value: new THREE.Matrix4() }, uTime: time, uDay: day, uRain: {value: 0} },
      vertexShader: `uniform mat4 textureMatrix;varying vec4 vUv;varying vec3 vWorld;
        void main(){vUv=textureMatrix*vec4(position,1.); vWorld=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: canalFragment
    },
  });
  water.name = "ReflectingCanal"; water.rotation.x = -Math.PI / 2; water.position.set(0, -1, -220); group.add(water);
  // Reflector clones uniforms, so update its copies in the world tick.
  const waterMaterial = water.material as THREE.ShaderMaterial;
  waterMaterial.uniforms.uNoise = { value: noiseMap };
  let lowTier = quality.tier === "low", reflectionFrame = 0;
  const renderReflection = water.onBeforeRender.bind(water);
  let moving = false;
  water.onBeforeRender = (...args) => {
    if (!moving && reflectionFrame++ % (lowTier ? 3 : 2) !== 0) return;
    // Sub-pixel fittings are lost in the ripples. Keep the full skyline and
    // the nearby railings, and restore the main view before its draw calls.
    for (const street of streets) {
      if (!street.structural && street.mesh.visible) street.trim(lastZ, 58);
    }
    try { renderReflection(...args); }
    finally {
      for (const street of streets) {
        if (!street.structural && street.mesh.visible) street.trim(lastZ, detailDistance());
      }
    }
  };

  const floating = createRiverLanterns(time,day);
  group.add(floating);
  geometries.add(floating.geometry);
  materials.add(floating.material);
  const lampMatrices = floating.instanceMatrix.array.slice();
  floating.frustumCulled=false;
  const trimLamps=(z:number,low:boolean)=>{
    let visible=0;
    const count=low ? 224 : lampMatrices.length/16;
    glowGeometry.setDrawRange(0, glowMaterial.uniforms.uFloatStart.value + count);
    for(let i=0;i<count;i++){
      const depth=z-lampMatrices[i*16+14];
      if(depth < -12 || depth>145) continue;
      floating.instanceMatrix.array.set(lampMatrices.subarray(i*16,i*16+16),visible*16);
      visible++;
    }
    floating.count=visible;
    floating.instanceMatrix.needsUpdate=true;
  };
  const glowGeometry = new THREE.BufferGeometry();
  geometries.add(glowGeometry);
  const glowMaterial = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uDay: day, uTime: time, uFloatStart: { value: 0 } },
    vertexShader: `attribute float aSize;attribute vec3 color;varying vec3 vColor;varying float vFade;
      uniform float uTime,uFloatStart;
      ${riverCurrent}
      void main(){
      vec3 center=position;
      bool floating=float(gl_VertexID)>=uFloatStart;
      if(floating) center+=riverFlow(position.xz,uTime);
      vec4 mv=modelViewMatrix*vec4(center,1.);gl_Position=projectionMatrix*mv;
      gl_PointSize=clamp(aSize*1640./max(1.,-mv.z),1.,128.);vColor=color;
      float seed=fract(position.x*.746+position.z*.256);
      float flicker=.94+.06*sin(1.6*uTime+28.*seed);
      float fade=floating ? 1.-smoothstep(92.,138.,cameraPosition.z-position.z) : 1.-smoothstep(195.,334.,-mv.z);
      vFade=flicker*exp(-length(mv.xyz)*.002)*fade;}`,
    fragmentShader: `uniform float uDay;varying vec3 vColor;varying float vFade;
      void main(){float d=length(gl_PointCoord-.5)*2.;float a=exp(-d*d*5.)*pow(max(0.,1.-d),1.5);
      float core=1.-smoothstep(.04,.17,d);
      gl_FragColor=vec4(vColor,vFade*(a*(.34-uDay*.19)+core*.64));}`,
  }); materials.add(glowMaterial);
  const halos = new THREE.Points(glowGeometry, glowMaterial); halos.name = "LanternHalos"; group.add(halos);

  const { fish, wake } = createSkyKoi(time, day);
  group.add(fish, wake);
  geometries.add(fish.geometry);
  geometries.add(wake.geometry);
  materials.add(fish.material);
  materials.add(wake.material);

  const petals = createPetalDrift(time, day, atmosphere.uniforms.uWind);
  group.add(petals);
  geometries.add(petals.geometry);
  materials.add(petals.material);

  const key = new THREE.DirectionalLight(0xaaaee9, 2.3); key.position.set(-38, 55, 32);
  const fill = new THREE.HemisphereLight(0x7589c6, 0x4c2337, 1.6);
  const warmLight = new THREE.PointLight(0xffad7e, 115, 70, 1.4); warmLight.position.set(8, 9, -19);
  const pinkLight = new THREE.PointLight(0xff9782, 76, 70, 1.4); pinkLight.position.set(-19, 7, -46);
  const lights = [key, fill, warmLight, pinkLight];
  let disposed = false;
  const setPalette = (p: ThreeObservatoryPalette) => {
    const light = p.fog.r * .2126 + p.fog.g * .7152 + p.fog.b * .0722 > .45;
    day.value = light ? 1 : 0;
    fogColor.value.set(light ? 0xcdd3e0 : 0x304871);
    key.color.set(light ? 0xffebd1 : 0xaccfff);
    fill.color.set(light ? 0xd9eaff : 0x85abff);
    key.intensity = light ? 3.0 : 1.38; fill.intensity = light ? 2.5 : .91;
    paper.color.set(light ? 0xffddbc : 0xffcb8c);
    plaster.color.set(light ? 0xffdebd : 0x9f5f57);
    roof.color.set(light ? 0x4b6582 : 0x203452);
    trim.color.set(light ? 0x6b8596 : 0x4b656e);
  };
  let lastZ = Infinity, lastBlock = Infinity;
  const detailDistance = () => lowTier ? 85 : 112;
  const setQuality = (q: ObservatoryQualityProfile) => {
    lowTier = q.tier === "low";
    atmosphere.setQuality(lowTier);
    fish.count = lowTier ? 27 : 63;
    lastBlock=Infinity;
    const reflectionSize = lowTier ? 448 : q.tier === "enhanced" ? 960 : 768;
    if (water.getRenderTarget().width !== reflectionSize) {
      water.getRenderTarget().setSize(reflectionSize, reflectionSize);
      reflectionFrame = 0;
    }
    petals.count = lowTier ? 400 : q.tier === "enhanced" ? 960 : 720;
  };
  // Compile the actual surface variants while the worker prepares their buffers.
  // Match the streets' position, normal and UV attributes. Empty geometry
  // would select different shader variants and block the first draw on linking.
  const carrier = new THREE.Mesh(new THREE.BoxGeometry(), Object.values(finishes));
  carrier.visible = false;
  group.add(carrier);
  const attach = (city: CityData) => {
    group.remove(carrier);
    carrier.geometry.dispose();
    if (disposed) return;
    group.userData.gateFoundations = city.gateFoundations;
    group.userData.buildingBounds = city.buildingBounds;
    quay.texture.image.data = city.quay;
    quay.texture.needsUpdate = true;
    city.streets.forEach(({slot, district, buffer}) => {
      const { geometry, trim } = streetGeometry(buffer);
      const parent = districts[district] ?? skyline;
      const mesh = add(parent, geometry, finishes[slot]);
      mesh.matrixAutoUpdate = false;
      streets.push({ mesh, trim, structural: parent === skyline });
    });
    const { canopyPositions, canopyColors, canopySizes, lanterns, glowColors, glowSizes } = city;
    canopyGeometry.setAttribute("position", new THREE.BufferAttribute(canopyPositions, 3));
    canopyGeometry.setAttribute("color", new THREE.BufferAttribute(canopyColors, 3));
    canopyGeometry.setAttribute("aSize", new THREE.BufferAttribute(canopySizes, 1));
    glowMaterial.uniforms.uFloatStart.value = lanterns.length / 3;
    for(let i=0;i<lampMatrices.length;i+=16){
      lanterns.push(lampMatrices[i+12], lampMatrices[i+13]+.04, lampMatrices[i+14]);
      glowColors.push(1, .6745, .3333);
      glowSizes.push(3.4*lampMatrices[i+5]);
    }
    glowGeometry.setAttribute("position", new THREE.Float32BufferAttribute(lanterns, 3));
    glowGeometry.setAttribute("color", new THREE.Float32BufferAttribute(glowColors, 3));
    glowGeometry.setAttribute("aSize", new THREE.Float32BufferAttribute(glowSizes, 1));
    lastBlock = Infinity;
  };
  let ready: Promise<void>;
  if (data instanceof Promise) ready = data.then(attach);
  else { attach(data); ready = Promise.resolve(); }
  setPalette(palette); setQuality(quality);
  return {
    group, lights, ready, reflectionTarget: water.getRenderTarget(),
    get environmentStatus() { return disposed ? "disposed" : "ready"; },
    update(state, elapsedSeconds) {
      if (disposed) return;
      time.value = elapsedSeconds; waterMaterial.uniforms.uTime.value = elapsedSeconds; waterMaterial.uniforms.uDay.value = day.value;
      const cameraPosition = sampleObservatoryCameraRoute(state.routeProgress).position;
      sky.position.set(...cameraPosition);
      const cameraZ = cameraPosition[2];
      moving = Math.abs(cameraZ - lastZ) > .02;
      lastZ = cameraZ;
      const block=Math.floor(cameraZ/4);
      if (block!==lastBlock) {
        lastBlock=block;
        for (const street of streets) {
          street.mesh.visible = street.trim(cameraZ, street.structural ? 390 : detailDistance());
        }
        trimLamps(cameraZ,lowTier);
      }
      const weather = atmosphere.update(elapsedSeconds, state.absoluteProgress, day.value);
      weatherCloud.value = weather.rain; distantLightning.value = weather.lightning;
      waterMaterial.uniforms.uRain.value = weather.rain;
      group.userData.weather = weather;
      key.intensity = (day.value ? 3 : 1.38) * (1 - weather.rain * .35) + weather.lightning;
      warmLight.intensity = 112 * (1 + Math.sin(elapsedSeconds * 1.3) * .025);

      const index = Math.min(5, Math.floor(state.absoluteProgress));
      const next = Math.min(5, index + 1), mix = state.absoluteProgress - index;
      const x = THREE.MathUtils.lerp(TSUKUYOMI_LANDMARKS[index][0], TSUKUYOMI_LANDMARKS[next][0], mix);
      const z = THREE.MathUtils.lerp(TSUKUYOMI_LANDMARKS[index][2], TSUKUYOMI_LANDMARKS[next][2], mix);
      warmLight.position.set(x, 9, z + 8); pinkLight.position.set(-x, 7, z - 22);
      boats.forEach((boat, i) => {
        const pose = skiffPose(i, elapsedSeconds);
        boat.position.set(pose.x, pose.y, pose.z);
        boat.rotation.set(pose.pitch, pose.yaw, pose.roll, 'YXZ');
        boat.updateMatrix();
        wakes.setMatrixAt(i, boat.matrix);
        for (const mesh of boatInstances) mesh.setMatrixAt(i, boat.matrix);
      });
      wakes.instanceMatrix.needsUpdate = true;
      for (const mesh of boatInstances) mesh.instanceMatrix.needsUpdate = true;
    }, setPalette, setQuality,
    dispose() {
      if (disposed) return; disposed = true;
      group.traverse(object => { if (object instanceof THREE.InstancedMesh) object.dispose(); });
      water.dispose(); geometries.forEach(g => g.dispose()); materials.forEach(m => m.dispose()); textures.forEach(t => t.dispose());
      atmosphere.dispose();
      group.clear(); lights.forEach(l => l.dispose());
    },
  };
}
