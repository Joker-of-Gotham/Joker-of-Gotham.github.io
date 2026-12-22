import * as THREE from "three";
import { createSeededRandom } from "./random";

/** Tileable, filtered noise shared by the sky dome, waves and surface materials. */
export function createWeatherTexture() {
  const random = createSeededRandom(0xabc93);
  const data = new Uint8Array(256 * 256 * 4);
  for (let i = 0; i < data.length; i++) data[i] = random() * 256;
  const texture = new THREE.DataTexture(data, 256, 256);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

const field = /* glsl */ `
  uniform sampler2D uNoise;
  float grain(vec2 p) { return texture2D(uNoise, p / 256.).r; }
  float clouds(vec2 p) {
    mat2 m=mat2(1.62,1.23,-1.23,1.62);
    float n=.49*grain(p);
    p=m*p; n+=.25*grain(p);
    p=m*p; n+=.13*grain(p);
    p=m*p; n+=.07*grain(p);
    p=m*p; n+=.04*grain(p);
    p=m*p; return n+.02*grain(p);
  }
  float hash21(vec2 v) {
    vec3 p=fract(v.xyx*vec3(.1031,.1030,.0973));
    p+=dot(p,p.yzx+33.33);
    return fract((p.x+p.y)*p.z);
  }
`;

export const skyFragment = /* glsl */ `
  varying vec3 vDirection;
  uniform float uTime,uDay,uCloud,uLightning;
  ${field}

  float stars(vec2 p,float strength) {
    vec2 cell=floor(p);
    float seed=hash21(cell);
    vec2 delta=fract(p)-.14-.72*vec2(hash21(cell+22.),hash21(cell+84.));
    float r=length(delta);
    float width=max(fwidth(p.y),.03);
    float core=1.-smoothstep(.0,width+.05,r);
    float spike=exp(-min(abs(delta.x),abs(delta.y))*38.-r*6.);
    return step(strength,seed)*(core*.8+spike*.4)*(.78+.22*sin(uTime*.63+seed*310.));
  }
  void main() {
    vec3 d=normalize(vDirection);
    float h=max(0.,d.y);
    vec2 p=vec2(atan(d.x,-d.z),asin(clamp(d.y,-1.,1.)));
    float drift=uTime*.008;
    vec3 moon=normalize(vec3(.005,.219,-1.));
    float md=length(d-moon);
    float haze=exp(-h*7.);
    float dusk=exp(-abs(p.x)*1.9);
    vec3 zenith=mix(vec3(.029,.048,.132),vec3(.28,.58,.82),uDay);
    vec3 mid=mix(vec3(.058,.17,.342),vec3(.66,.825,.936),uDay);
    vec3 horizon=mix(vec3(.63,.39,.53),vec3(1.,.77,.64),uDay);
    vec3 c=mix(zenith,mid,exp(-h*3.8));
    c=mix(c,horizon,haze*(.63+.37*dusk));
    // A dust lane, sparse pinpoints and two scales of cloud with back-lit edges.
    vec2 band=vec2(p.x,p.y-p.x*.26-.34);
    float nebula=clouds(band*vec2(12.,22.)+16.);
    float filament=exp(-abs(band.y+.09*sin(p.x*5.+nebula))*10.)*smoothstep(.28,.75,nebula);
    c+=vec3(.14,.19,.32)*filament*(1.-uDay);
    float starscape=stars(p*85.,.965)*.89+stars(p*210.,.951)*.30;
    c+=vec3(.89,.95,1.)*starscape*smoothstep(.045,.24,h)*(1.-uDay);
    c+=mix(vec3(.35,.58,.72),vec3(1.,.64,.44),uDay)*exp(-md*8.)*.68;
    c+=vec3(.6,.75,.89)*exp(-abs(md-.043)*54.)*.18;
    float size=mix(.043,.028,uDay);
    vec2 uv=(p-vec2(.005,.216))/size;
    float maria=clouds(uv*3.+13.)*.7+clouds(uv*15.)*.30;
    vec3 lunar=vec3(.99,.995,1.)-vec3(.29,.22,.15)*smoothstep(.39,.65,maria);
    lunar+=.06*sqrt(max(0.,1.-dot(uv,uv)));
    c=mix(c,mix(lunar,vec3(1.,1.,.93),uDay),1.-smoothstep(size-.00065,size+.00065,md));

    vec2 plane=p*vec2(5.,13.)+vec2(drift,0.);
    float curl=clouds(plane*.91+vec2(1.56,3.43));
    float field=clouds(plane+vec2(2.5*curl,1.6*curl));
    float density=field+.23*curl+.14*uCloud-.095*exp(-md*5.);
    float cover=smoothstep(.56,.73,density)*smoothstep(-.01,.09,h);
    vec3 shadow=mix(vec3(.045,.076,.195),vec3(.52,.58,.735),uDay);
    vec3 rim=mix(vec3(.25,.37,.58),vec3(1.,.94,.855),uDay);
    rim+=vec3(.38,.35,.22)*exp(-md*8.)+vec3(.26,.064,.05)*haze;
    vec3 cloud=mix(rim,shadow,smoothstep(.55,.79,density));
    c=mix(c,cloud+uLightning*vec3(.48,.52,.73),cover*.88);

    // Two distant ridges with irregular foothills and lit, broken crests.
    float base=1.-exp(-abs(p.x)*2.5);
    float rock=clouds(vec2(p.x*18.,8.));
    float peak=.037+base*(.065+rock*.148)+.05*(rock-.5);
    vec2 rockUV=vec2(p.x*58.,p.y*35.);
    float ridges=clouds(rockUV*vec2(.55,.3));
    float slope=clouds(rockUV+vec2(p.y*(ridges-.57)*52.+ridges*5.,0.));
    vec3 mountain=mix(vec3(.088,.137,.24),vec3(.52,.63,.78),uDay);
    mountain+=vec3(.34,.41,.53)*smoothstep(.32,.8,slope)*exp(-abs(peak-h)*19.)*.59;
    mountain+=mix(vec3(.19,.18,.25),vec3(.31,.21,.12),uDay)*exp(-h*10.);
    c=mix(c,mountain,1.-smoothstep(peak-.001,peak+.001,p.y));
    float nearPeak=.028+base*(.016+.095*clouds(vec2(p.x*9.,38.)))+.009*grain(vec2(p.x*350.,0.));
    vec3 ridge=mix(vec3(.045,.089,.17),vec3(.38,.49,.62),uDay);
    ridge+=.14*exp(-h*22.)+slope*.033;
    c=mix(c,ridge,1.-smoothstep(nearPeak-.001,nearPeak+.001,p.y));
    // Several rows of the far shore. Each pane is smaller than a nearby paper lantern.
    for(int i=0;i<3;i++){
      float layer=float(i);
      float col=p.x*(50.-layer*12.)+layer*34.;
      float height=(.013+(.022+.048*base)*hash21(vec2(floor(col),layer)))*(1.-layer*.24);
      float roof=.004*(1.-abs(fract(col)*2.-1.));
      vec2 pane=vec2(col*6.,p.y*(470.-layer*78.));
      float room=hash21(floor(pane)+layer*11.);
      vec2 delta=(fract(pane)-.5)*vec2(1.36,1.);
      float r=length(delta);
      float light=smoothstep(.49,.96,room)*(.7*exp(-r*r*21.)+.24*exp(-r*r*5.));
      vec3 city=mix(vec3(.12,.156,.247),vec3(.46,.524,.621),uDay)*(1.-layer*.109);
      city+=light*mix(vec3(.94,.565,.275),vec3(.39,.57,.85),step(.977,room))*(.84-uDay*.61);
      city+=vec3(.27,.125,.075)*exp(-abs(p.y)*49.);
      c=mix(c,city,1.-smoothstep(height+roof-.001,height+roof+.0006,p.y));
    }
    // Broken tree line and water haze share the far water colour at the horizon.
    for (int i=0;i<2;i++) {
      float col=p.x*(93.+float(i)*27.)+float(i)*8.;
      float seed=hash21(vec2(floor(col),i));
      float crown=.004+(.01+.023*base)*seed;
      float bough=fract(p.y*6./crown+seed);
      float tip=crown*(1.-abs(fract(col)-.5)*(1.12+.46*bough));
      vec3 cedar=mix(vec3(.079,.113,.204),vec3(.31,.461,.54),uDay)+.037*seed;
      c=mix(c,cedar,(1.-smoothstep(tip-.001,tip+.001,p.y))*.87);
    }
    vec3 shore=mix(vec3(.074,.062,.105),vec3(.41,.445,.59),uDay);
    c=mix(c,mix(1.055*pow(shore,vec3(1./2.4))-.055,shore,uDay*.08),1.-smoothstep(-.004,.021,p.y));
    c+=(hash21(gl_FragCoord.xy)-.5)/255.;
    gl_FragColor=sRGBTransferEOTF(vec4(c,1.));
    #include <colorspace_fragment>
  }`;

export const canalFragment = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform float uTime,uDay,uRain;
  varying vec4 vUv;
  varying vec3 vWorld;
  ${field}
  void main() {
    vec3 eye=cameraPosition-vWorld;
    float dist=length(eye);
    vec3 v=eye/dist;
    vec2 p=vWorld.xz;
    // Two crossing swells, elongated capillary waves and subsiding rain rings.
    float t=uTime*.46;
    vec2 swell=texture2D(uNoise,(p*vec2(.44,1.7)+vec2(-t,t))/256.).rg-.5;
    vec2 wave=texture2D(uNoise,(p*vec2(1.7,6.)+vec2(t*1.4,t*2.)+swell*1.9)/256.).ba-.5;
    vec2 fine=texture2D(uNoise,(p*vec2(4.,15.)-vec2(t,t*2.)+swell*3.)/256.).rg-.5;
    vec2 cell=floor(p*.78), drop=fract(p*.78)-.5;
    float phase=fract(uTime*.85+hash21(cell));
    float ring=(length(drop)-phase*.47)*46.;
    float ripple=exp(-ring*ring)*uRain*(1.-phase)*exp(-dist*.014);
    vec2 slopes=(swell*.38+wave*.56+fine*.34)*(1.+uRain*.7)+drop*ripple*1.4;
    vec2 uv=vUv.xy/vUv.w;
    uv+=slopes*vec2(.011,.052)*clamp(65./dist,.36,1.);
    vec3 reflected=texture2D(tDiffuse,uv).rgb*.66;
    vec2 blur=vec2(.00055,.0024)*(1.+uRain);
    reflected+=.17*(texture2D(tDiffuse,uv+blur).rgb+texture2D(tDiffuse,uv-blur).rgb);
    float fresnel=.39+.47*pow(1.-abs(v.y),3.);
    vec3 body=mix(vec3(.006,.028,.067),vec3(.105,.30,.385),uDay);
    vec3 water=mix(body,reflected,fresnel);
    float sheen=pow(max(0.,.53+slopes.y*.72),6.);
    float path=exp(-abs(v.x)*14.);
    water+=mix(vec3(.36,.65,1.),vec3(1.,.79,.61),uDay)*path*sheen*.85;
    water+=vec3(.13,.21,.32)*ripple;
    water=mix(water,mix(vec3(.074,.062,.105),vec3(.41,.445,.59),uDay),smoothstep(145.,470.,dist));
    gl_FragColor=vec4(water,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
