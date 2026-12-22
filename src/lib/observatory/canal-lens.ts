import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main(){
    vUv=uv;
    gl_Position=vec4(position.xy,0.,1.);
  }`;

/** Collect only bright sources. A quarter-size mip chain gives the lanterns a wide soft penumbra. */
const brightPass = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D tScene;
  uniform vec2 uTexel;
  void main(){
    vec3 c=vec3(0.);
    for (int i=0;i<4;i++){
      vec2 offset=vec2(i%2,i/2)*2.-1.;
      vec3 sampleColor=clamp(texture2D(tScene,vUv+offset*uTexel).rgb,0.,2.);
      float lum=dot(sampleColor,vec3(.36,.52,.12));
      c+=sampleColor*smoothstep(.36,1.04,lum);
    }
    gl_FragColor=vec4(c*.25,1.);
  }`;

const composite = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D tScene,tGlow;
  uniform float uDay;
  vec3 halo(float level) {
    vec2 d=.55/vec2(textureSize(tGlow,int(level)));
    vec2 r=vec2(d.x,-d.y);
    return (.5*textureLod(tGlow,vUv,level).rgb+.125*(textureLod(tGlow,vUv+d,level).rgb+textureLod(tGlow,vUv-d,level).rgb+
                 textureLod(tGlow,vUv+r,level).rgb+textureLod(tGlow,vUv-r,level).rgb));
  }
  void main(){
    vec3 c=texture2D(tScene,vUv).rgb;
    vec3 bloom=halo(0.)*.19+halo(2.)*.28+halo(4.)*.24;
    c+=bloom*mix(vec3(.78,.51,.39),vec3(.119),uDay);
    vec2 p=vUv-.5;
    c*=1.05-.78*dot(p,p);
    gl_FragColor=vec4(c,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    // Deep blue shadows with slightly warm highlights, preserving neutral text in the DOM.
    gl_FragColor.rgb=mix(gl_FragColor.rgb,vec3(.044,.078,.155),.07*(1.-uDay));
  }`;

/** Two full-screen draws. No duplicate geometry pass and no per-frame allocations. */
export class CanalLens {
  private readonly scene = new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType,samples:2});
  private readonly glow = new THREE.WebGLRenderTarget(1,1,{
    type:THREE.HalfFloatType,depthBuffer:false,generateMipmaps:true,minFilter:THREE.LinearMipMapLinearFilter
  });
  private readonly uniforms = {
    tScene:{value:this.scene.texture}, tGlow:{value:this.glow.texture},
    uTexel:{value:new THREE.Vector2()}, uDay:{value:0}
  };
  private readonly bright = new THREE.ShaderMaterial({
    vertexShader,fragmentShader:brightPass,uniforms:this.uniforms,depthTest:false,depthWrite:false,toneMapped:false
  });
  private readonly grade = new THREE.ShaderMaterial({
    vertexShader,fragmentShader:composite,uniforms:this.uniforms,depthTest:false,depthWrite:false
  });
  private readonly quad = new FullScreenQuad(this.bright);

  resize(width:number,height:number) {
    this.scene.setSize(width,height);
    this.glow.setSize(Math.max(16,Math.ceil(width/4)),Math.max(16,Math.ceil(height/4)));
    this.uniforms.uTexel.value.set(1/width,1/height);
  }

  async compile(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    // The offscreen pass uses linear output without tone mapping. Compiling
    // against the default framebuffer would build a second set on frame one.
    const triangle = new THREE.BufferGeometry();
    triangle.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    triangle.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(6), 2));
    const bright = new THREE.Mesh(triangle, this.bright), grade = new THREE.Mesh(triangle, this.grade);
    const previous = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(this.scene);
      const world = renderer.compileAsync(scene, camera);
      const bloom = renderer.compileAsync(bright, camera);
      renderer.setRenderTarget(previous);
      await Promise.all([world, bloom, renderer.compileAsync(grade, camera)]);
    } finally {
      triangle.dispose();
      renderer.setRenderTarget(previous);
    }
  }

  render(renderer:THREE.WebGLRenderer, scene:THREE.Scene, camera:THREE.Camera, day:boolean) {
    this.uniforms.uDay.value=Number(day);
    renderer.setRenderTarget(this.scene);
    renderer.render(scene,camera);
    renderer.setRenderTarget(this.glow);
    this.quad.material=this.bright;
    this.quad.render(renderer);
    renderer.setRenderTarget(null);
    this.quad.material=this.grade;
    this.quad.render(renderer);
  }

  dispose() {
    this.quad.dispose();
    this.bright.dispose();
    this.grade.dispose();
    this.scene.dispose();
    this.glow.dispose();
  }
}
