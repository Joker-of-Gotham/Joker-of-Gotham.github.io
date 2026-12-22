import * as THREE from "three";
import { createSeededRandom } from "./random";

/** Closed lanes. Turning the clock forward through a wrap never reverses a boat. */
export function skiffPose(index: number, time: number) {
  const side = index % 2 ? -1 : 1;
  // Match speeds within a lane so a long-running visit never bunches up the boats.
  const speed = .92 + .08 * side;
  // Both ends of the loop are beyond the view from any of the six stops.
  const distance = (index * 45 + 52 - time * speed * side) % 540;
  const phase = time * .18 + index * 2.31;
  const z = 80 - (distance + 540) % 540;
  const x = side * (4.7 + .85 * Math.sin(phase));
  return {
    x, z, y: -.66 + .068 * Math.sin(time * 1.47 + index) + .027 * Math.cos(z * .53 + time),
    yaw: (side < 0 ? Math.PI : 0) + Math.atan(.85 * .18 * Math.cos(phase) / speed),
    roll: .038 * Math.sin(time * 1.23 + index),
    pitch: .021 * Math.sin(time * .89 + index)
  };
}

/** Project a pair of diverging waves from the hull onto the horizontal water
 * plane. Look up the boat's earlier position along its curved path at each
 * station, so the stern does not drag the entire wake when it turns. */
export function createSkiffWakes(count: number, time: THREE.IUniform<number>, day: THREE.IUniform<number>) {
  const geometry = new THREE.PlaneGeometry(1, 1, 1, 16);
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    uniforms: { uTime: time, uDay: day },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vWake;
      varying float vOpacity;
      void main() {
        float i = float(gl_InstanceID);
        float side = mod(i, 2.) < .5 ? 1. : -1.;
        float behind = uv.y * 14.;
        float age = max(0., behind - 1.3) / (.92 + .08 * side);
        vec3 p = instanceMatrix[3].xyz;
        p.x = side * (4.7 + .85 * sin((uTime-age) * .18 + i * 2.31));
        p.x += position.x * 12.;
        p.z += (1.3 - behind) * side;
        p.y = -.972;
        vWake = vec2(position.x * 12., behind);
        vec4 mv = modelViewMatrix * vec4(p, 1.);
        vOpacity = 1. - smoothstep(45., 113., -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uDay;
      varying vec2 vWake;
      varying float vOpacity;
      void main() {
        float x = abs(vWake.x), z = vWake.y;
        float crest = x - .78 - .31 * z + .069*sin(z*4.+uTime*2.2);
        float edge = exp(-abs(crest) * 6.);
        float wave = sin(crest * 11. - uTime * 2. + .21*sin(z * 7.));
        float ripple = smoothstep(.0,1.,wave) * exp(-abs(crest+.86)*1.45);
        float foam = exp(-x*x*1.53)*smoothstep(3.,5.,z)*(.58+.4*sin(6.*z+uTime*3.));
        float fade = smoothstep(.0,1.3,z) * (1.-smoothstep(2.,14.,z)) * vOpacity;
        vec3 color = mix(vec3(.68,.82,1.),vec3(.9,1.,1.),uDay);
        gl_FragColor = vec4(color, (.36*edge+.21*ripple+.16*foam)*fade);
      }`
  });
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.name = "SkiffWakes";
  mesh.frustumCulled = false;
  return mesh;
}

/** A falling petal turns around its stem. After contact the same instance
 * unfolds into a horizontal wavelet, retaining its petal at the centre. */
export function createPetalDrift(time: THREE.IUniform<number>, day: THREE.IUniform<number>, wind: THREE.IUniform<number>) {
  const random = createSeededRandom(0x515052);
  const geometry = new THREE.PlaneGeometry(1, 1, 2, 2);
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    uniforms: { uTime: time, uDay: day, uWind: wind },
    vertexShader: /* glsl */ `
      uniform float uTime, uWind;
      varying vec2 vLocal;
      varying float vAge, vWidth, vLight, vAlpha;
      void main() {
        vec3 source = instanceMatrix[3].xyz;
        float seed = source.y;
        float cycle = 18. + 12. * fract(seed * 83.4);
        float age = mod(uTime + seed * cycle, cycle) - (cycle - 2.4);
        float fall = smoothstep(0.,1.,-age / (cycle - 2.4));
        float flight = 1. - smoothstep(-1.2,0.,age);
        float t = uTime + seed * 136. - max(0.,age);
        float wing = sin(t * 3.45 + sin(t * .57));
        float size = .083 + .097 * fract(seed * 39.2);
        vec3 p = vec3(source.x * (.25 + .75 * fall), -.974 - min(age,0.) * .87, source.z);
        p.x += 2.6 * sin(t * .4) + (1. + .38*uWind) * sin(uTime * .71 + p.z * .06) * flight;
        p.z += 1.45 * sin(t*.38) * flight + .18 * max(age,0.);
        p.y += flight * (.24 * wing + .32 * cos(t*1.38));
        float radius = size + max(0., age)*.49;
        float a = t * 1.64 + wing * .65;
        float b = flight * (1.18 + 1.04 * wing);
        vec2 q = position.xy * 2. * radius;
        vec2 xz = mat2(cos(a),sin(a),-sin(a),cos(a)) * vec2(q.x,q.y*cos(b));
        p += vec3(xz.x, q.y * sin(b) + flight * position.x * position.x * size * .67, xz.y);
        vec4 mv = modelViewMatrix * vec4(p, 1.);
        vLocal=q; vAge=age; vWidth=size;
        vLight=.65+.35*abs(cos(b));
        vAlpha=smoothstep(1.6,7.,-mv.z)*(1.-smoothstep(47.,103.,-mv.z))*
          smoothstep(0.,2.,age+cycle-2.4)*(1.-smoothstep(1.15,2.4,age));
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vLocal;
      varying float vAge, vWidth, vLight, vAlpha;
      uniform float uDay;
      void main() {
        vec2 petal = vLocal / vWidth;
        float r = length(vec2(petal.x * 1.38, petal.y));
        float notch = max(0.,petal.y) * (1.-smoothstep(0.,.25,abs(petal.x)));
        float silk = 1.-smoothstep(.76,.94,r + .33*notch);
        float d = length(vLocal) - .47 * vAge;
        float ring = (1.-smoothstep(.0,.042,abs(d))) * smoothstep(0.,.29,vAge) * .41;
        vec3 pink=mix(vec3(1.,.43,.59),vec3(1.,.9,.91),smoothstep(-.8,.6,petal.y));
        vec3 color=mix(vec3(.69,.83,1.),pink * (vLight + .04*uDay),silk);
        gl_FragColor=vec4(color,max(silk,ring)*vAlpha);
      }`
  });
  const petals = new THREE.InstancedMesh(geometry, material, 960);
  const m = new THREE.Matrix4();
  for (let i = 0; i < petals.count; i++) {
    const bank = i % 2 ? 1 : -1;
    m.makeTranslation(bank * (11 + random() * 11), random(), 45 - random() * 481);
    petals.setMatrixAt(i, m);
  }
  petals.name = "DriftingSakura";
  petals.frustumCulled = false;
  return petals;
}
