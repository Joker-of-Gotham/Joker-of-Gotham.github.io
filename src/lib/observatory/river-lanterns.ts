import * as THREE from "three";
import { createSeededRandom } from "./random";

// The lamp and its soft halo are rendered in separate passes. Both sample the
// same current at the original mooring, including when reflected in the water.
export const riverCurrent = /* glsl */ `
  vec3 riverFlow(vec2 mooring, float seconds) {
    float phase = dot(mooring, vec2(.61, .17));
    return vec3(.24 * sin(seconds * .37 + phase),
                .038 * sin(seconds * 1.31 + phase * 2.),
                .63 * sin(seconds * .21 + mooring.y * .09));
  }
`;

/** A turned bronze foot and scalloped silk shade share a single instanced profile. */
export function createRiverLanterns(time: THREE.IUniform<number>, day: THREE.IUniform<number>) {
  const random = createSeededRandom(0x2064ad);
  const profile=[
    [0,-.4],[.33,-.4],[.45,-.35],[.47,-.32],[.42,-.285],[.28,-.25],
    [.32,-.224],[.34,-.21],[.355,-.165],[.37,-.1],[.373,-.025],[.368,.065],
    [.354,.126],[.328,.18],[.29,.215],[.25,.24],[.19,.255],
    [.19,.293],[.205,.305],[.185,.32],[.084,.331],[.055,.37],[.0,.396]
  ].map(([r,y])=>new THREE.Vector2(r,y));
  const geometry = new THREE.LatheGeometry(profile,32);
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: time, uDay: day },
    vertexShader: `
      uniform float uTime;
      ${riverCurrent}
      varying vec2 vUv;
      varying float vEdge,vSeed,vDistance;
      void main() {
        vec3 origin=instanceMatrix[3].xyz;
        vSeed=fract(origin.x*.746+origin.z*.256);
        float phase=vSeed*6.283+uTime*.68;
        vec3 pos=position;
        pos.x+=pos.y*sin(phase)*.06;
        vec4 lamp=instanceMatrix*vec4(pos,1.);
        lamp.xyz+=riverFlow(origin.xz,uTime);
        vec4 mv=modelViewMatrix*lamp;
        vDistance=-mv.z;
        gl_Position=projectionMatrix*mv;
        vUv=vec2(uv.x,(position.y+.25)*2.);
        vEdge=dot(normal,vec3(.25,.25,.9));
      }`,
    fragmentShader: `
      varying vec2 vUv;
      varying float vEdge,vSeed,vDistance;
      uniform float uDay,uTime;
      void main() {
        vec2 p=vec2(fract(vUv.x*4.)-.5,vUv.y-.5);
        float paper=smoothstep(.01,.095,vUv.y)*(1.-smoothstep(.88,1.02,vUv.y));
        float rib=1.-.2*pow(.5+.5*cos(vUv.y*65.),6.);
        float crest=length(p)-.036*cos(atan(p.y,p.x)*5.);
        float ink=1.-smoothstep(.11,.153,crest);
        vec3 light=mix(vec3(1.,.19,.032),vec3(1.,.59,.21),vSeed);
        light*=(2.3-1.48*abs(p.y)+.08*sin(1.6*uTime+28.*vSeed))*rib;
        vec3 metal=vec3(.102,.034,.019)+vec3(.89,.51,.14)*pow(abs(vEdge),10.);
        vec3 c=mix(metal,light,paper*(1.-ink*.64));
        c=mix(c,mix(vec3(.045,.069,.16),vec3(.55,.6,.71),uDay),smoothstep(45.,204.,vDistance));
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`
  });
  const count=356;
  const lamps=new THREE.InstancedMesh(geometry,material,count);
  lamps.name="LanternProcession";
  const object=new THREE.Object3D();
  // Interleave the three reaches so lower detail keeps lamps on both banks.
  // Space their moorings by the shade radius plus the cross-current sway.
  const placed: {x: number; z: number; radius: number}[] = [];
  for (let i=0;i<count;i++) {
    const reach = i % 4;
    const side = (i + Math.floor(i/4)) % 2 ? -1 : 1;
    const size = .37 + random() * .76;
    const radius = .47 * size + .28;
    const inlet = reach === 0 || reach === 3;
    let x = 0, z = 0;
    for (let attempt = 0; attempt < 32; attempt++) {
      x = side * (7.6 + random() * (inlet ? 21 : 6.4));
      z = inlet ? 3 + random()*27 : reach === 1 ? -369 - random()*68 : -random()*365;
      if (Math.abs(z+25)<5 || Math.abs(z+400)<5) x = side * (12 + random()*2);
      if (!placed.some(p => (p.x-x)**2 + (p.z-z)**2 < (p.radius+radius)**2)) break;
    }
    placed.push({x, z, radius});
    object.rotation.y=random()*Math.PI;
    object.position.set(x,-1+.40*size,z);
    object.scale.setScalar(size);
    object.updateMatrix();
    lamps.setMatrixAt(i,object.matrix);
  }
  return lamps;
}
