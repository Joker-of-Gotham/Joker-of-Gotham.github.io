import * as THREE from "three";
import { createSeededRandom } from "./random";
import { createLuminousFish } from "./tsukuyomi-geometry";

const swim = /* glsl */ `
  uniform float uTime,uDay;
  attribute vec4 course;
  attribute vec3 tint;
  varying vec3 vTint;
  varying float vFade;
  vec3 swim(vec3 p,float time) {
    float phase=course.x+time*.044;
    vec3 center=vec3(sin(phase)*23.,course.y+1.8*sin(phase*2.+course.z*.06),
                     course.z+cos(phase)*9.);
    vec3 forward=normalize(vec3(cos(phase)*23.,3.6*cos(phase*2.+course.z*.06),-sin(phase)*9.));
    vec3 side=normalize(cross(forward,vec3(0.,1.,0.)));
    vec3 up=cross(side,forward);
    p.z+=sin(time*2.43+p.x*2.13+course.z)*.102*pow(max(0.,1.-p.x*.4),2.);
    return center+(forward*p.x+up*p.y+side*p.z)*course.w;
  }
  void projectFish(vec3 p){
    vec4 mv=modelViewMatrix*vec4(p,1.);
    vFade=smoothstep(8.,21.,-mv.z)*(1.-smoothstep(74.,153.,-mv.z));
    vTint=tint;
    gl_Position=projectionMatrix*mv;
  }
`;

/** Analytic paths keep fins and their wakes synchronized on pauses, slow frames and reverse travel. */
export function createSkyKoi(time: THREE.IUniform<number>, day: THREE.IUniform<number>) {
  const random=createSeededRandom(0x251f83);
  const routes:number[]=[], colors:number[]=[], trails:number[]=[], seeds:number[]=[], hues:number[]=[];
  const shoals=[
    [-.91,24,-8,2.04,0x54dbff], [2.24,23,-25,1.37,0xffb060],
    [.47,21,-76,1.45,0xf9a3db], [2.91,19,-137,1.4,0x64f8ee],
    [1.84,25,-210,1.8,0xf7b561], [-.78,22,-244,1.54,0x69dfff],
    [3.74,20,-315,1.22,0xfab1df], [.35,26,-385,1.7,0x93e6ff],
    [2.04,22,-451,1.5,0xffca7a]
  ];
  // Store leaders first so all districts survive lowering the instance count.
  for(let row=0;row<7;row++) for(const [phase,y,z,size,hex] of shoals){
    const color=new THREE.Color(hex).toArray();
    const course=row===0 ? [phase,y,z,size] :
      [phase-.14-row*.053,y+(random()-.5)*6,z-2-random()*6,size*(.12+random()*.22)];
    routes.push(...course);
    colors.push(...color);
    if(row===0) for(let j=0;j<180;j++){
      trails.push(random(),random()-.5,random()-.5);
      seeds.push(...course);
      hues.push(...color);
    }
  }
  const geometry=createLuminousFish();
  geometry.setAttribute("course",new THREE.InstancedBufferAttribute(new Float32Array(routes),4));
  geometry.setAttribute("tint",new THREE.InstancedBufferAttribute(new Float32Array(colors),3));
  const uniforms={uTime:time,uDay:day};
  const material=new THREE.ShaderMaterial({
    uniforms,side:THREE.DoubleSide,transparent:true,depthWrite:false,forceSinglePass:true,
    vertexShader: swim+`
      varying vec2 vUv;
      varying vec3 vLocal;
      void main(){
        vUv=uv; vLocal=position;
        projectFish(swim(position,uTime));
      }`,
    fragmentShader: `
      varying vec2 vUv;
      varying vec3 vLocal,vTint;
      varying float vFade;
      uniform float uDay;
      void main(){
        float s=vUv.x,fin=step(1.5,vUv.y);
        float edge=pow(1.-abs(sin(vUv.y*6.283)),2.);
        float veins=pow(.5+.5*cos(vUv.y*64.+s*3.),8.);
        float line=1.-smoothstep(.014,.034,abs(vLocal.y-.063*sin(s*5.)));
        float sparkle=pow(.5+.5*cos(s*98.+sin(vUv.y*68.)),8.);
        float shine=mix(edge*.8+.36*sparkle+.21*line,.68*veins+.23,fin);
        vec3 c=mix(vTint*.52,vTint+vec3(.71),shine);
        float pupil=1.-smoothstep(.024,.048,length(vLocal.xy-vec2(1.02,.156)));
        c=mix(c,vec3(.016,.025,.04),pupil);
        float alpha=mix(.72+.24*edge,.31+.66*veins,fin);
        gl_FragColor=vec4(c,alpha*vFade);
        #include <colorspace_fragment>
      }`
  });
  const fish=new THREE.InstancedMesh(geometry,material,routes.length/4);
  fish.name="SkyKoi";
  fish.frustumCulled=false;
  const dust=new THREE.BufferGeometry();
  dust.setAttribute("position",new THREE.Float32BufferAttribute(trails,3));
  dust.setAttribute("course",new THREE.Float32BufferAttribute(seeds,4));
  dust.setAttribute("tint",new THREE.Float32BufferAttribute(hues,3));
  const wake=new THREE.Points(dust,new THREE.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    vertexShader:swim+`
      void main(){
        float age=fract(position.x+uTime*.138);
        vec3 p=vec3(-.92-age*2.,position.yz*(.52+age*1.48));
        projectFish(swim(p,uTime-age*7.));
        vFade*=(1.-age)*(.42+.58*abs(sin(position.y*15.+uTime*2.)));
        gl_PointSize=clamp((95.+position.z*126.)/max(1.,gl_Position.w),1.,5.);
      }`,
    fragmentShader:`
      varying vec3 vTint;
      varying float vFade;
      void main(){
        float a=1.-smoothstep(.04,.49,length(gl_PointCoord-.5));
        gl_FragColor=vec4(vTint+.26,a*vFade);
        #include <colorspace_fragment>
      }`
  }));
  wake.name="KoiStardust";
  wake.frustumCulled=false;
  return { fish, wake };
}
