import * as THREE from "three";

/** Bake contact and bounced light on the timber walkways once in world metres. */
export function createQuayLightMap(data?: Uint8Array) {
  const width=384, height=2048;
  const texels=data ?? new Uint8Array(width*height*2);
  const texture=new THREE.DataTexture(texels,width,height,THREE.RGFormat);
  texture.magFilter=texture.minFilter=THREE.LinearFilter;
  texture.needsUpdate=true;
  const stamp=(x:number,z:number,rx:number,rz:number,strength:number,channel=0)=>{
    const cx=(x+48)*4,cy=(z+504)*4;
    for(let row=Math.max(0,Math.floor(cy-rz*4));row<Math.min(height,cy+rz*4);row++){
      for(let col=Math.max(0,Math.floor(cx-rx*4));col<Math.min(width,cx+rx*4);col++){
        const index=2*(width*row+col)+channel;
        const r=((row-cy)/(rz*4))**2+((col-cx)/(rx*4))**2;
        const weight=Math.max(0,1-r)**3;
        texels[index]=Math.min(255,texels[index]+255*strength*weight);
      }
    }
  };
  return {texture,stamp};
}

const finishes = {
  timber: `
    vec2 woodUV=vec2(along,across);
    float grain=sampleCity(woodUV*vec2(1.8,36.)+sampleCity(woodUV*2.)*.9);
    vec2 board=vec2((wp.x+.25)*1.75,wp.z*.245+floor(wp.x*1.75)*.381);
    vec2 seam=min(fract(board),1.-fract(board));
    vec2 fw=clamp(fwidth(vec2(wp.x*1.75,wp.z*.245)),.001,1.);
    vec2 gap=vec2(.016,.0035);
    vec2 line=(1.-smoothstep(gap-.5*fw,gap+.5*fw,seam))*min(vec2(1.),gap*2./fw);
    float boards=1.-max(line.x,line.y);
    diffuseColor.rgb*=(.5+.75*grain)*mix(1.,.19+.81*boards,step(.8,n.y));
    if(n.y>.7 && abs(wp.y-.6)<.05) {
      vec2 quay=texture2D(uQuay,(wp.xz+vec2(48.,504.))/vec2(96.,512.)).rg;
      float plank=.67+.37*sampleCity(floor(board));
      diffuseColor.rgb*=plank*(1.-.96*quay.x);
      reflectedGlow+=vec3(.35,.103,.024)*quay.y*(1.-quay.x)*(.64+.26*grain)*boards;
    }
  `,
  lacquer: `
    float wear=sampleCity(vec2(along*1.5,across*19.));
    diffuseColor.rgb*=.79+wear*.38;
    float highlight=pow(max(0.,1.-abs(dot(normalize(cameraPosition-wp),n))),3.);
    float flute=.5+.5*sin(wp.y*10.+sampleCity(wp.xz*9.));
    reflectedGlow+=vec3(.097,.03,.012)*highlight*(.8+.2*flute);
    diffuseColor.rgb*=.64+.30*smoothstep(.0,.46,abs(fract(wp.y*.217)-.47));
  `,
  tile: `
    vec2 roofUV=vCityUv-.5;
    vec2 tile=abs(roofUV.y)>.5*(abs(roofUV.x)-.17)/.33 ? roofUV : roofUV.yx;
    tile*=vec2(42.,21.);
    vec2 fw=fwidth(tile);
    float rib=tile.x*6.28318;
    float row=fract(abs(tile.y)+.14*cos(rib));
    float lip=smoothstep(.0,.25,row);
    float glaze=pow(.5+.5*cos(rib-.74),4.)*lip;
    float edge=pow(row,6.)*.28;
    float clay=.79+.29*textureLod(uNoise,(floor(tile)+.5)/256.,0.).b;
    float coverage=1.-smoothstep(.17,.72,max(fw.x,fw.y));
    diffuseColor.rgb*=mix(.87,clay*(.33+.52*lip+edge+.86*glaze),coverage);
    reflectedGlow+=vec3(.043,.079,.137)*(glaze+.28*edge)*max(0.,n.y)*coverage;
  `,
  plaster: `
    float floorY=mod(wp.y-.4,4.5);
    diffuseColor.rgb*=(.78+.22*sampleCity(wp.xy*18.+wp.z))*(1.-.55*smoothstep(3.,4.,floorY));
    reflectedGlow+=vec3(.29,.081,.018)*max(0.,1.-abs(floorY-2.3)*.51)*(1.-uDay*.86);
  `,
  stone: `
    vec2 tile=vec2(across+along*.08,wp.y*1.75);
    tile.x=floor(tile.y)*.5+tile.x*.63;
    vec2 seam=min(fract(tile),1.-fract(tile));
    float relief=smoothstep(.005,.034,min(seam.x,seam.y));
    diffuseColor.rgb*=(.3+.72*relief)*(.65+.42*sampleCity(floor(tile))+.22*sampleCity(tile*16.));
  `,
  shoji: `
    float story=floor(wp.y/4.5);
    vec2 bay=vCityUv*vec2(6.,1.);
    // Keep the paper colour and the joinery on the same local grid, even on a rotated facade.
    vec2 seed=vec2(floor(bay.x)+story*7.,step(0.,wp.x)*19.+floor(wp.z/48.));
    float room=textureLod(uNoise,(seed+.5)/256.,0.).g;
    vec2 pane=bay*vec2(5.,7.);
    vec2 bars=abs(fract(pane)-.5);
    vec2 aa=clamp(fwidth(pane)*.47,.002,.65);
    vec2 latticeEdge=smoothstep(.443-aa,.443+aa,bars);
    float lattice=1.-max(latticeEdge.x,latticeEdge.y*.58);
    vec2 stile=abs(fract(bay*vec2(1.,2.))-.5);
    vec2 fw=clamp(fwidth(bay)*.56,.002,.16);
    vec2 joinery=smoothstep(vec2(.471,.476)-fw,vec2(.471,.476)+fw,stile);
    // Round transom medallions and printed silk silhouettes on alternating stories.
    vec2 roundel=vec2(fract(bay.x*.5)-.5,vCityUv.y-.52)*vec2(1.44,1.);
    float r=length(roundel);
    float w=clamp(fwidth(r),.003,.15);
    float ring=1.-smoothstep(.014,.014+w,abs(r-.323));
    float crest=1.-smoothstep(.17,.18+w,r+.03*cos(atan(roundel.y,roundel.x)*6.));
    float silk=1.-smoothstep(.318,.318+w,r);
    float pattern=mix(lattice,mix(lattice,1.-.35*crest,silk)-ring,step(1.,mod(story,2.)));
    float shadeScreen=sampleCity(vec2(wp.x+wp.z,wp.y)*vec2(1.1,.62));
    float glow=1.-smoothstep(.02,.64,abs(vCityUv.y-.46));
    vec3 shade=mix(vec3(.37,.49,.77),vec3(1.,.94,.81),smoothstep(.04,.29,room));
    shade=mix(shade,vec3(1.07,.42,.26),smoothstep(.56,.94,room));
    vec2 border=min(vCityUv,1.-vCityUv);
    float recess=smoothstep(.0,.065,min(border.x*4.,border.y));
    float frame=1.-max(joinery.x,joinery.y*.92)*.84*(1.-silk*mod(story,2.));
    float fibre=.93+.13*sampleCity(wp.xy*vec2(7.,72.)+wp.z);
    diffuseColor.rgb*=shade*(.41+1.22*glow)*(.31+.69*pattern)*(.68+.55*room)*(.48+.52*recess)*(.76+.38*shadeScreen)*frame*fibre;
  `,
  lantern: `
    float rib=.80+.2*smoothstep(.02,.21,abs(fract(vCityUv.y*16.)-.5));
    vec2 p=vec2(fract(vCityUv.x*3.)-.5,vCityUv.y-.5)*vec2(1.,1.4);
    float crest=length(p)-.022*cos(atan(p.x,p.y)*5.);
    float printMask=(1.-smoothstep(.102,.122,crest))+.9*(1.-smoothstep(.006,.014,abs(length(p)-.186)));
    diffuseColor.rgb*=rib*(1.-.68*printMask)*vec3(1.67,1.16,.83);
  `,
  brass: `
    diffuseColor.rgb*=.68+.46*sampleCity(wp.xz*20.+wp.y);
    reflectedGlow+=vec3(.16,.071,.014)*(.4+.6*abs(n.y));
  `
};

type Finish = keyof typeof finishes;

/** Shading is shared by every district. All lighting and haze enter the reflection in linear space. */
export function dressCitySurfaces(
  surfaces: Record<Finish, THREE.Material>, noise: THREE.DataTexture,
  day: THREE.IUniform<number>, fog: THREE.IUniform<THREE.Color>, quay: THREE.DataTexture
) {
  for (const [finish, material] of Object.entries(surfaces) as [Finish, THREE.Material][]) {
    material.customProgramCacheKey = () => "city-" + finish;
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, { uCityFog: fog, uNoise: { value: noise }, uDay: day, uQuay: { value: quay } });
      const varyings = "varying vec3 vCityPosition,vCityNormal; varying vec2 vCityUv;";
      shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>
        ${varyings}`).replace("#include <project_vertex>", `#include <project_vertex>
        vec4 cityVertex=vec4(transformed,1.);
        #ifdef USE_INSTANCING
          cityVertex=instanceMatrix*cityVertex;
        #endif
        vCityPosition=(modelMatrix*cityVertex).xyz;
        vCityNormal=normal;
        vCityUv=uv;`);
      shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>
        ${varyings}
        uniform vec3 uCityFog;
        uniform sampler2D uNoise;
        uniform sampler2D uQuay;
        uniform float uDay;
        float sampleCity(vec2 p){return texture2D(uNoise,(p+.5)/256.).r;}`)
        .replace("#include <color_fragment>", `#include <color_fragment>
          vec3 wp=vCityPosition,n=normalize(vCityNormal);
          float across=abs(n.x)>.68 ? wp.z : wp.x;
          float along=abs(n.y)>.68 ? wp.z : wp.y;
          vec3 reflectedGlow=vec3(0.);
          ${finishes[finish]}
        `)
        .replace("#include <opaque_fragment>", `
          outgoingLight+=reflectedGlow;
          ${material instanceof THREE.MeshStandardMaterial ? `
            // Pools under quay lanterns, cool light from the canal and contact darkening.
            float pierZ=mod(wp.z+10.2,10.4)-5.2;
            vec3 delta=vec3(abs(wp.x)-15.8,wp.y-3.95,pierZ);
            float lamp=.95/(1.+dot(delta,delta)*.21);
            outgoingLight+=diffuseColor.rgb*(lamp*vec3(1.95,.69,.19)+vec3(.07,.115,.26))*(1.-uDay*.65);
            outgoingLight*=mix(.32,1.,smoothstep(-1.,.93,wp.y));
          ` : ""}
          #include <opaque_fragment>`)
        .replace("#include <colorspace_fragment>", `
          float dist=length(wp-cameraPosition);
          float low=exp(-max(0.,wp.y)*.19);
          float mist=1.-exp(-max(0.,dist-20.)*(.0029+low*.002));
          mist=mix(mist,1.,smoothstep(216.,382.,dist));
          gl_FragColor.rgb=mix(gl_FragColor.rgb,uCityFog,mist*mist);
          #include <colorspace_fragment>`)
        .replace("#include <fog_fragment>", "");
    };
  }
}
