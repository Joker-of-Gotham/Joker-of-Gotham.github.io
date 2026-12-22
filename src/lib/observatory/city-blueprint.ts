import * as THREE from "three";
import { packStreet, partBounds, type StreetBuffer } from "./district-batch";
import { createQuayLightMap } from "./city-surfaces";
import { bridgeHeight, bridgeSites, createBridgeBeam, createBridgeDeck, createBridgeRail, quayRuns, createMarketAwning, createToriiLintel, createTsukuyomiRoof, roofHeight } from "./tsukuyomi-geometry";
import { createSeededRandom } from "./random";

// Material slots let the worker build geometry without a DOM, a GPU context
// or a second copy of the scene's textures and shader programs.
const timber = 'timber', lacquer = 'lacquer', roof = 'roof', trim = 'trim', plaster = 'plaster';
const stone = 'stone', brass = 'brass', paper = 'paper', gateLight = 'gateLight';
const lanternPaper = 'lanternPaper', marketCanvas = 'marketCanvas';
const signMaterials = ['moon', 'dream', 'flowers', 'music'] as const;
type Finish = typeof timber | typeof lacquer | typeof roof | typeof trim | typeof plaster |
  typeof stone | typeof brass | typeof paper | typeof gateLight | typeof lanternPaper |
  typeof marketCanvas | typeof signMaterials[number];

interface Street {
  slot: Finish;
  district: number;
  buffer: StreetBuffer;
}

export function bakeCity() {
  const group = new THREE.Group();
  const gateFoundations: { center: number[]; radius: number }[] = [];
  const quay = createQuayLightMap();
  const random = createSeededRandom(0x5453554b);
  // Only movable hierarchies need Object3D. Recording the static parts as
  // transforms avoids constructing a Mesh and an event graph per spindle.
  interface StaticPart {
    parent: THREE.Object3D;
    geometry: THREE.BufferGeometry;
    material: Finish;
    position: THREE.Vector3;
    rotation: THREE.Euler;
    scale: THREE.Vector3;
    matrixWorld: THREE.Matrix4;
    glowSize: number;
  }
  const parts: StaticPart[] = [];
  function add(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: Finish,
    x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const part = { parent, geometry, material, position: new THREE.Vector3(x,y,z),
      rotation: new THREE.Euler(rx,ry,rz), scale: new THREE.Vector3(1,1,1),
      matrixWorld: new THREE.Matrix4(), glowSize: 0 };
    parts.push(part);
    return part;
  }
  const balusterRing = new THREE.TorusGeometry(.19,.031,6,16);
  const bridgeRing = new THREE.TorusGeometry(.207,.026,5,20);
  const vaseRing = new THREE.TorusGeometry(.16,.025,4,12);
  const spire = new THREE.ConeGeometry(.29,5.6,12);
  const treeRing = new THREE.TorusGeometry(.86,.1,8,24);
  const awning = createMarketAwning();
  const roofs = [createTsukuyomiRoof(1,1,2.66,.75), createTsukuyomiRoof(1,1,2.66,1.5)];
  const cube = new THREE.BoxGeometry();
  const templates = new Map<string,THREE.BufferGeometry>();
  function cylinder(top:number,bottom:number,height:number,sides:number) {
    const key = `c:${top}:${bottom}:${height}:${sides}`;
    let g=templates.get(key);
    if (!g) { g=new THREE.CylinderGeometry(top,bottom,height,sides); templates.set(key,g); }
    return g;
  }
  function sphere(radius:number,sides:number,rings:number) {
    const key = `s:${radius}:${sides}:${rings}`;
    let g=templates.get(key);
    if (!g) { g=new THREE.SphereGeometry(radius,sides,rings); templates.set(key,g); }
    return g;
  }
  const box = (parent: THREE.Object3D, w: number, h: number, d: number, m: Finish,
    x = 0, y = 0, z = 0) => {
      const mesh = add(parent,cube,m,x,y,z);
      mesh.scale.set(w,h,d);
      return mesh;
    };
  const curveTube = (parent: THREE.Object3D, points: THREE.Vector3[], radius: number, m: Finish) => {
    const curve = new THREE.CatmullRomCurve3(points);
    const segments = Math.max(8, points.length);
    curve.arcLengthDivisions = segments * 3;
    return add(parent, new THREE.TubeGeometry(curve, segments, radius, radius > .1 ? 10 : 6), m);
  };

  const lanterns: number[] = [], glowColors: number[] = [], glowSizes: number[] = [];
  const light = new THREE.Color();
  const glow = (x: number, y: number, z: number, color = 0xffb779, size = 4) => {
    lanterns.push(x, y, z);
    light.set(color).convertLinearToSRGB().toArray(glowColors, glowColors.length);
    glowSizes.push(size);
  };
  const lamp = (parent: THREE.Object3D, x: number, y: number, z: number, size = 1) => {
    const shell = add(parent, sphere(.48, size>1 ? 24 : size>.9 ? 16 : 10, size>1 ? 16 : size>.9 ? 10 : 7), lanternPaper, x, y, z);
    shell.scale.set(size, size * 1.4, size);
    add(parent, cylinder(.26 * size, .26 * size, .11, size>.72 ? 24 : 12), timber, x, y + .66 * size, z);
    add(parent, cylinder(.26 * size, .26 * size, .11, size>.72 ? 24 : 12), timber, x, y - .66 * size, z);
    if(size>.92) {
      for(const sign of [-1,1]) add(parent,cylinder(.286*size,.286*size,.064,24),brass,x,y+sign*.62*size,z);
      add(parent,new THREE.ConeGeometry(size*.084,.32*size,12),lacquer,x,y-.87*size,z);
      add(parent,sphere(size*.07,12,8),brass,x,y-.736*size,z);
    }
    // World transforms are evaluated once before batching below.
    shell.glowSize = size * 3.7;
  };
  const roofAt = (parent: THREE.Object3D, width: number, depth: number, rise: number, y: number, detail: boolean) => {
    const surface = rise === 2.66 ? roofs[detail ? 1 : 0] : createTsukuyomiRoof(1,1,rise,1.5);
    add(parent, surface, roof, 0, y, 0).scale.set(width,1,depth);
    for (const sign of [-1, 1]) {
      const points: THREE.Vector3[] = [];
      for (let i = 0; i <= 16; i++) {
        const u = i / 8 - 1;
        points.push(new THREE.Vector3(u * width / 2, y + roofHeight(u, sign, rise), sign * depth / 2));
      }
      curveTube(parent, points, .092, trim);
      if(detail) {
        curveTube(parent,points.map(p=>new THREE.Vector3(p.x,p.y-.146,p.z)),.051,brass);
      }
    }
    box(parent, width * .36, .24, .22, brass, 0, y + rise + .1, 0);
    if(detail) for (const sign of [-1, 1]) {
      const hip = Array.from({length:13},(_,i)=>{
        const v=i/6-1;
        return new THREE.Vector3(sign*width*.5,y+roofHeight(sign,v,rise),v*depth*.5);
      });
      curveTube(parent,hip,.092,trim);
      curveTube(parent,hip.map(p=>new THREE.Vector3(p.x,p.y-.146,p.z)),.051,brass);
      for(const sz of [-1,1]) {
        const diagonal = Array.from({length:10},(_,i)=>{
          const t=i/9,u=sign*(.34+.66*t),v=sz*t;
          return new THREE.Vector3(u*width*.5,y+roofHeight(u,v,rise)+.056,v*depth*.5);
        });
        curveTube(parent,diagonal,.094,roof);
        const end=diagonal[diagonal.length-1];
        add(parent,sphere(.116,8,6),brass,end.x,end.y,end.z);
        // Pendants follow the actual tip, even when the eave sweeps upward.
        if(width>14) {
          add(parent,cylinder(.019,.019,.57,6),brass,end.x,end.y-.39,end.z);
          add(parent,cylinder(.062,.126,.19,12),brass,end.x,end.y-.76,end.z);
        }
      }
    }
  };

  const building = (parent: THREE.Object3D, x: number, z: number, w: number, d: number, levels: number, rotation = 0, detail = true) => {
    const b = new THREE.Group(); b.position.set(x, .4, z); b.rotation.y = rotation; parent.add(b);
    b.name = levels > 3 ? "LayeredPagoda" : "LanternTownhouse";
    quay.stamp(x,z+parent.position.z,w*.92,d*1.13,1.4);
    // Solid plinth reaches below the canal surface; no floating footprints.
    box(b, w + 2, 3.2, d + 2, stone, 0, -1.3, 0);
    box(b, w + 2.8, .22, d + 2.8, trim, 0, .3, 0);
    for (let floor = 0; floor < levels; floor++) {
      const taper = 1 - floor * .105;
      const fw = w * taper, fd = d * taper, y = floor * 4.5;
      box(b, fw, 3.8, fd, plaster, 0, y + 2.1, 0);
      box(b,fw+1.9,.28,fd+1.9,timber,0,y+.41,0);
      box(b,fw+1.96,.068,fd+1.96,brass,0,y+.47,0);
      box(b,fw+1.45,.31,fd+1.45,lacquer,0,y+3.73,0);
      box(b,fw+1.28,.18,fd+1.28,timber,0,y+3.5,0);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        add(b,cylinder(.241,.289,3.82,16),lacquer,sx*fw*.497,y+2.25,sz*fd*.497);
        if(detail){
          add(b,cylinder(.456,.254,.31,16),brass,sx*fw*.497,y+3.32,sz*fd*.497);
          add(b,cylinder(.311,.38,.32,16),timber,sx*fw*.497,y+.73,sz*fd*.497);
        }
      }
      for (const side of [-1, 1]) {
        // Luminous shoji bays and narrow timber mullions make each story legible.
        box(b, fw * .81, 2.05, .06, paper, 0, y + 2.25, side * (fd / 2 + .04));
        if(!detail) continue;
        const bays = fw>12 ? 5 : 3;
        for (let i=0;i<=bays;i++) {
          const x=(i/bays-.5)*fw*.818;
          add(b,cylinder(.063,.074,2.38,10),timber,x,y+2.24,side*(fd/2+.093));
        }
        for (const h of [1.19,3.27]) box(b,fw*.83,.093,.16,timber,0,y+h,side*(fd/2+.114));
        // Curved balcony handrails and narrow spindles, with space for the wall panels.
        if(floor>0) {
          const limit = fw / 2 + .78;
          const handrail=Array.from({length:11},(_,j)=>{
            const t=j/5-1;
            return new THREE.Vector3(t*limit,y+1.37+.035*t**4,side*(fd/2+.78));
          });
          curveTube(b,handrail,.078,lacquer);
          box(b,2*limit,.11,.112,lacquer,0,y+.89,side*(fd/2+.78));
          for(let j=1;j<12;j++) {
            const t=j/6-1;
            add(b,cylinder(.04,.055,.87+.035*t**4,8),timber,t*limit,y+.96,side*(fd/2+.78));
          }
        }
        const count=floor%2 ? 2 : 4;
        for(let i=0;i<count;i++) {
          const x=(i/(count-1)-.5)*fw*.83, z=side*(fd/2+1.2);
          add(b,cylinder(.029,.031,.95,6),timber,x,y+3.83,z);
          lamp(b,x,y+3.06,z,.6);
        }
      }
      // Side windows prevent end walls from reading as featureless cuboids.
      for (const side of [-1, 1]) {
        box(b, .07, 1.9, fd * .72, paper, side * (fw / 2 + .045), y + 2.2, 0);
        if(detail) {
          for (let rail=0;rail<2;rail++){
            box(b,.12,.115,fd+1.66,lacquer,side*(fw/2+.78),y+.89+rail*.48,0);
            box(b,.12,.078,fd*.75,timber,side*(fw/2+.10),y+1.21+rail*1.98,0);
          }
          for(let j=0;j<9;j++){
            const z=(j/8-.5)*(fd+1.56);
            add(b,cylinder(j % 4 === 0 ? .092 : .066, .09, 1.04, 12),timber,side*(fw/2+.78),y+1.03,z);
            if(j%4===0){
              add(b,cylinder(.085,.124,.143,14),brass,side*(fw/2+.78),y+1.58,z);
              add(b,cylinder(.029,.031,.95,6),timber,side*(fw/2+1.33),y+3.83,z*.89);
              lamp(b,side*(fw/2+1.33),y+3.03,z*.89,.61);
            }
          }
          // Shallow lattice screens at the ends of the balcony.
          for(const end of [-1,1])for(let j=0;j<5;j++)
            box(b,.16,2.83,.084,timber,side*(fw/2+.1),y+2.04,end*(fd*.39+.172*j));
        }
        if(detail) for(let j=0;j<4;j++)
          add(b,cylinder(.057,.069,2.12,10),timber,side*(fw/2+.08),y+2.2,(j/3-.5)*fd*.75);
      }
      roofAt(b, fw + 4.6, fd + 4.2, 2.66, y + 4, detail);
    }
    if (levels>=4) {
      add(b,spire,brass,0,levels*4.5+4.68,0);
      for(let j=0;j<7;j++)add(b,cylinder(.49-j*.045,.63-j*.05,.24,10),
        brass,0,levels*4.5+2.6+j*.54,0);
    }
    return b;
  };

  const gates: THREE.Group[] = [];
  const torii = (parent: THREE.Object3D, x: number, z: number, scale = 1) => {
    const gate = new THREE.Group(); gate.position.set(x, .3, z); gate.scale.setScalar(scale); parent.add(gate); gate.name = "GrandVermilionTorii";
    for (const side of [-1, 1]) {
      add(gate, cylinder(1.05, 1.35, 2.8, 48), stone, side * 7.65, -.8, 0);
      add(gate, cylinder(.62, .86, 16.5, 64), lacquer, side * 7.4, 8.25, 0, 0, 0, side * .035);
      add(gate, cylinder(.96, 1.05, 1.25, 48), stone, side * 7.65, .5, 0);
      add(gate, cylinder(.83, .83, .3, 16), brass, side * 7.22, 14.2, 0);
      add(gate,cylinder(1.29,1.14,.75,48),lacquer,side*7.19,14.81,0);
      add(gate,cylinder(1.36,1.27,.165,48),brass,side*7.19,15.23,0);
      // Stone sockets, bronze collars, projecting shoes and lacquered side braces.
      for (const [y, radius, height] of [[1.15,.98,.16],[1.46,.91,.075],[11.58,.79,.13],[15.44,.93,.28]]) {
        add(gate,cylinder(radius,radius,height,32),brass,side*(7.69-y*.035),y,0);
      }
      for (const dz of [-2.08,2.08]) {
        add(gate,cylinder(.32,.46,11.4,40),lacquer,side*7.63,4.88,dz);
        add(gate,cylinder(.59,.67,2.6,40),stone,side*7.63,-.28,dz);
        for (const y of [1.06,2.18,8.68,10.45])
          add(gate,cylinder(.49,.49,.14,40),brass,side*7.63,y,dz);
      }
      for (const y of [2.08,9.93]) box(gate,.51,.54,5.53,lacquer,side*7.63,y,0);
      box(gate,.92,.17,5.84,roof,side*7.63,10.29,0);
      box(gate,.6,1.04,1.18,brass,side*10,12.25,0);
      box(gate,.06,1.64,.06,brass,side*5.6,11.25,.7);
      lamp(gate,side*5.6,10.02,.7,1.4);
      for(let i=0;i<7;i++){
        const x=side*(.84+i*.83);
        box(gate,.17,.17,.08,brass,x,12.25,.57).rotation.z=Math.PI/4;
        box(gate,.092,.092,.09,gateLight,x,12.25,.58).rotation.z=Math.PI/4;
      }
    }
    add(gate, createToriiLintel(23, 1.05, 1.65, 1.1), lacquer, 0, 16.1, 0);
    add(gate, createToriiLintel(24.2, .42, 2, 1.35), roof, 0, 17.15, 0);
    add(gate, createToriiLintel(24.35, .12, 2.05, 1.35), gateLight, 0, 17.55, 0);
    box(gate, 20.5, .95, 1.1, lacquer, 0, 12.25, 0);
    box(gate, .6, 3.6, .7, lacquer, 0, 14.3, 0);
    box(gate,19.9,.085,1.17,brass,0,12.64,0);
    add(gate, createToriiLintel(23.2,.14,1.75,1.16),brass,0,16.02,0);
    // Woven cord with a shallow catenary and folded votive papers.
    const sag = (x:number) => 9.28 + (x / 6.8) ** 2 * 1.97;
    for (const twist of [-1,1]) {
      const cord = Array.from({length:101},(_,i)=>{
        const x=(i/100-.5)*13.6;
        return new THREE.Vector3(x,sag(x)+twist*.068*Math.sin(x*10.),.42+twist*.068*Math.cos(x*10.));
      });
      curveTube(gate,cord,.091,brass);
    }
    for(let i=-3;i<=3;i++){
      const x=i*1.33, y=sag(x);
      for(let fold=0;fold<3;fold++){
        const sign=fold%2 ? -1 : 1;
        box(gate,.17,.35,.03,gateLight,x+sign*.037,y-.23-fold*.252,.45).rotation.z=sign*-.55;
      }
    }
    // Recessed gilt frieze between the cap and the beam.
    for (let i=-22;i<=22;i++){
      const x=i*.49;
      box(gate,.187,.187,.06,brass,x,16.56+1.13*(x/11.5)**4,.91).rotation.z=Math.PI/4;
    }
    box(gate, 1.55, 2.7, .28, brass, 0, 14.5, 1.05);
    box(gate, 1.3, 2.45, .32, timber, 0, 14.5, 1.12);
    for (const side of [-1, 1]) {
      gateFoundations.push({ center: [x + side * 7.65 * scale, .3 - .8 * scale, z + parent.position.z], radius: 1.35 * scale });
    }
    gates.push(gate); return gate;
  };

  const districts: THREE.Group[] = [];
  for (let section = 0; section < 6; section++) {
    const district = new THREE.Group(); district.position.z = -section * 72; district.name = `TsukuyomiDistrict${section}`;
    district.userData.chapter = section; districts.push(district); group.add(district);
    for (const side of [-1, 1]) {
      // Terminate the promenade railings at the entrance to each bridge, never through its deck.
      const length = section === 5 ? 160 : 72;
      const center = -4 - length / 2;
      box(district, 22, 2.6, length, stone, side * 36, -1.35, center);
      box(district, 12, .5, length, timber, side * 21.5, .35, center);
      box(district, .84, 1.85, length, stone, side * 15.97, -.54, center);
      box(district, .26, .29, length, timber, side * 15.5, .4, center);
      box(district, .1, .071, length, gateLight, side * 15.37, .472, center);
      // Continue the quay around the inlet. Solid stone toes, landing steps and
      // bronze edge guards close the otherwise exposed end of the promenade.
      if (section === 0) {
        box(district,12.1,1.9,.93,stone,side*21.5,-.54,-4.39);
        add(district,cylinder(.143,.186,1.53,18),lacquer,side*27.37,1.27,-4);
        add(district,cylinder(.165,.207,.162,18),brass,side*27.37,2.07,-4);
        add(district,sphere(.159,12,8),brass,side*27.37,2.18,-4);
        for (let j=0;j<7;j++) {
          const h=.6-j*.23;
          box(district,5.25,h+1.45,.47,stone,side*21.5,(h-1.45)/2,-3.78+j*.46);
          box(district,5.25,.047,.082,brass,side*21.5,h-.033,-3.56+j*.46);
        }
        for (const sign of [-1,1]) {
          const x=side*(21.5+sign*4.27);
          box(district,3.27,.23,.27,lacquer,x,.7,-4.);
          box(district,3.27,.13,.17,lacquer,x,1.17,-4.);
          add(district,cylinder(.132,.132,3.27,16),lacquer,x,1.81,-4.,0,0,Math.PI/2);
          box(district,3.27,.077,.12,gateLight,x,.47,-3.89);
          for(let j=-2;j<=2;j++) add(district,cylinder(.062,.062,1.19,8),lacquer,x+j*.54,1.22,-4.);
          const postX=side*(21.5+sign*2.66);
          add(district,cylinder(.29,.43,2.26,24),stone,postX,-.43,-4.);
          add(district,cylinder(.18,.25,1.48,20),lacquer,postX,1.31,-4.);
          add(district,cylinder(.22,.3,.24,20),brass,postX,2.11,-4.);
          lamp(district,postX,2.78,-4.,.87);
          for(const depth of [-3.9,-1.2]) {
            const px=side*(depth===-3.9 ? 15.65 : 21.5+sign*2.66);
            if(depth===-3.9 && sign===1) continue;
            add(district,cylinder(.39,.48,2.14,20),timber,px,-.51,depth);
            add(district,cylinder(.407,.45,.18,20),brass,px,.49,depth);
          }
        }
      }
      for (const [start, end] of quayRuns(section)) {
        const span = start - end, mid = (start + end) / 2;
        add(district,cylinder(.133,.133,span,16),lacquer,side*15.65,1.8,mid,Math.PI/2);
        add(district,cylinder(.051,.051,span,12),brass,side*15.65,1.918,mid,Math.PI/2);
        box(district, .19, .2, span, lacquer, side * 15.65, .69, mid);
        box(district, .12, .12, span, lacquer, side * 15.65, 1.15, mid);
        const bays = Math.max(2,Math.round(span / 5.2));
        for (let post = 0; post <= bays; post++) {
          const z = start - post * span / bays;
          if (post === bays && end === -76) continue;
          quay.stamp(side*15.8,z+district.position.z,1.8,.55,1.32);
          add(district,cylinder(.19,.21,1.6,16),lacquer,side*15.65,1.29,z);
          add(district,cylinder(.22,.29,.2,16),brass,side*15.65,2.13,z);
          add(district,sphere(.18,12,8),brass,side*15.65,2.27,z);
          add(district,cylinder(.292,.354,.46,16),timber,side*15.65,.81,z);
          if(post<bays) for(let j=1;j<6;j++) {
            const slatZ=z-j*span/bays/6;
            add(district,cylinder(.044,.062,1.18,8),lacquer,side*15.65,1.18,slatZ);
            if(j%2===1) add(district,balusterRing,brass,side*15.65,1.44,slatZ-span/bays/12,0,Math.PI/2);
          }
          if (post % 2 === 0 && post < bays && (post > 0 || start === -4)) {
            quay.stamp(side*17,z+district.position.z,.98,.91,1.07);
            quay.stamp(side*16.6,z+district.position.z,5.8,6.4,.91,1);
            add(district,cylinder(.11,.178,3.66,16),timber,side*17,2.43,z);
            const crook=[[17,4.15],[17,4.48],[16.87,4.72],[16.61,4.86],[16.1,4.86],[15.86,4.77],[15.8,4.58]];
            add(district,new THREE.TubeGeometry(new THREE.CatmullRomCurve3(crook.map(([x,y])=>
              new THREE.Vector3(side*x,y,z))),28,.095,12),timber);
            for(const y of [.79,1.02,4.21]) add(district,cylinder(.19,.205,.098,16),brass,side*17,y,z);
            lamp(district,side*15.8,3.89,z,.98);
          }
        }
      }
      for (let row = 0; row < 3; row++) {
        const levels = section===3 && row===0 ? 3 : 1 + (section + row + (side > 0 ? 1 : 0)) % 3;
        if ((section===3 && side===1 && row===0) || (section===4 && side===-1 && row===0)) continue;
        const setback=(section===0 && row===2 && side===1) || (section===3 && row===0 && side===-1) ? 2.55 : 0;
        building(district,side*(32+setback+random()*4),-15-row*23,11+random()*4,11+random()*4,levels,side*.08);
      }
      // A second staggered roofline establishes the scale of a city rather than a corridor.
      for (let row = 0; row < 3; row++) building(district, side * (56 + random() * 18), -8 - row * 25,
        14 + random() * 6, 16, 3 + Math.floor(random() * 4), side * .15, false);
    }
  }
  torii(districts[0], 0, -25, 1.18);
  building(districts[0], 39, -75, 16, 12, 5, .12);
  torii(districts[5], 0, -40, 1.05);
  building(districts[3],31,-24,19,16,6,-.14);
  building(districts[3],-45,-9,15,14,5,.1);
  building(districts[4], -34, -26, 16, 14, 2, .25);
  for (const side of [-1, 1]) for (let i = 0; i < 4; i++) {
    building(districts[5], side * (35 + i % 2 * 14), -87 - i * 23, 13, 12, 2 + i % 3, side * .1, false);
  }

  // Public stairs lead from the promenade up to two roofed, lamp-lit galleries.
  const terraces = [{ district: 0, side: 1, z: -74 }, { district: 3, side: -1, z: -20 }];
  for (const { district, side, z } of terraces) {
    const landing = new THREE.Group();
    landing.position.set(21.75 * side, .6, z);
    districts[district].add(landing);
    // Clear the adjacent upturned eaves (4.4 + 1.37) at the outside corner.
    const floor = 5.39, run = 12, steps = 24;
    const slope = Math.atan(floor / run);
    const length = Math.hypot(run, floor);
    const heightAt = (i:number) => floor * (1 - i / steps);
    box(landing, 11.6, .43, 8, timber, side * 3.45, floor - .215, 0);
    box(landing, 11.72, .085, 8.12, brass, side * 3.45, floor - .086, 0);
    for (const offset of [-1.93, 1.93, 6]) for (const dz of [-3.7, 3.7]) {
      const x = offset * side;
      add(landing,cylinder(.18,.25,floor,16),lacquer,x,floor/2,dz);
      add(landing,cylinder(.34,.42,.48,20),stone,x,.23,dz);
      for (const y of [.52, floor-.6]) add(landing,cylinder(.29,.3,.12,16),brass,x,y,dz);
      if (offset !== 6) {
        add(landing,cylinder(.125,.16,3.31,16),lacquer,x,floor+1.63,dz);
        add(landing,cylinder(.28,.135,.37,16),brass,x,floor+3.05,dz);
        lamp(landing,x,floor+2.39,dz+.26,.8);
      }
    }
    roofAt(landing,6.43,9.34,1.83,floor+3.2,true);
    box(landing,4.45,.22,7.97,timber,0,floor+3.087,0);
    for (const h of [.27,.63,1.1]) {
      box(landing,.16,.125,8,lacquer,side*-2,floor+h,0);
      box(landing,9.75,.125,.16,lacquer,side*2.81,floor+h,-3.91);
      box(landing,5.84,.125,.16,lacquer,side*4.87,floor+h,3.91);
    }
    for (const dz of [-3.91,3.91]) for (const x of [-2,2,7.67]) {
      add(landing,cylinder(.11,.131,1.26,16),timber,side*x,floor+.6,dz);
      add(landing,cylinder(.122,.153,.12,16),brass,side*x,floor+1.24,dz);
    }
    for (let j=0;j<=18;j++) {
      add(landing,cylinder(.04,.06,1.12,8),timber,side*-2,floor+.56,-3.77+j*.42);
      add(landing,cylinder(.04,.06,1.12,8),timber,side*(-1.9+j*.52),floor+.56,-3.91);
      if (j>7) add(landing,cylinder(.04,.06,1.12,8),timber,side*(-1.9+j*.52),floor+.56,3.91);
    }
    for (let i=0; i<steps; i++) {
      const h = heightAt(i), dz = 4+(i+.5)*run/steps;
      box(landing,3.88,floor/steps+.014,run/steps+.01,stone,0,h-floor/steps*.5-.007,dz);
      box(landing,3.87,.046,.071,brass,0,h-.049,dz+.24);
    }
    for (const bank of [-1,1]) {
      const x=bank*1.98;
      for (const [height,thickness] of [[-.23,.47],[.57,.1],[1.09,.17]]) {
        box(landing,.18,thickness,length+.15,lacquer,x,floor/2+height,10).rotation.x=slope;
      }
      for (let i=0;i<=steps;i++) {
        const y=heightAt(i), dz=4+i*run/steps;
        if(i%6!==0) {
          add(landing,cylinder(.043,.052,1.24,8),timber,x,y+.52,dz);
          continue;
        }
        const support=Math.max(.15,y);
        add(landing,cylinder(.12,.156,1.2+support,14),lacquer,x,(1.2+support)/2,dz);
        add(landing,cylinder(.2,.285,.31,16),stone,x,.149,dz);
        add(landing,cylinder(.185,.218,.078,16),brass,x,.321,dz);
        quay.stamp(x+landing.position.x,dz+z+districts[district].position.z,.9,1.12,1.6);
        for (const offset of [.13,1.24]) add(landing,cylinder(.18,.195,.13,16),brass,x,y+offset,dz);
        if (i===0) continue;
        add(landing,cylinder(.198,.208,.612,20),gateLight,x,y+1.58,dz);
        add(landing,cylinder(.048,.35,.25,12),roof,x,y+2,dz);
        glow(x+landing.position.x,y+2.18,dz+z+districts[district].position.z,0xffbb7c,2.8);
      }
    }
    quay.stamp(landing.position.x,z+districts[district].position.z+6,5,15,1.4);
  }

  // A stepped, open moon-viewing hall ends the canal on a broad stone dais.
  const stage=districts[5];
  for(let i=0;i<6;i++){
    const r=15-i*.86;
    add(stage,cylinder(r,r+.1,.67,72),stone,0,i*.58-1,-95);
    add(stage,cylinder(r+.14,r+.14,.08,72),i%2 ? brass : gateLight,0,i*.58-.69,-95);
  }
  for(const x of [-7.5,7.5]) for(const z of [-100,-90]) {
    add(stage,cylinder(.36,.5,9,32),lacquer,x,6.4,z);
    add(stage,cylinder(.62,.81,.66,32),stone,x,2.52,z);
    for(const y of [2.9,3.2,9.86,10.27]) add(stage,cylinder(.56,.61,.145,32),brass,x,y,z);
    add(stage,cylinder(.86,.51,.55,24),timber,x,10.35,z);
    lamp(stage,x,9.2,z+1.1,1.38);
  }
  const hall=new THREE.Group(); hall.position.z=-95; stage.add(hall);
  for (const side of [-1,1]) {
    box(hall,18.8,.63,.57,lacquer,0,10.34,side*5);
    box(hall,.57,.63,13.3,lacquer,side*7.5,10.34,0);
    for (const y of [2.67,3.48]) box(hall,.16,.17,10.3,lacquer,side*7.5,y,0);
    for (let i=0;i<14;i++) add(hall,cylinder(.061,.083,1.6,12),timber,side*7.5,2.89,i*.74-4.8);
  }
  box(hall,15.2,6.2,.28,timber,0,5.43,-4.92);
  for(let i=-2;i<=2;i++) {
    box(hall,2.74,5.74,.12,paper,i*2.93,5.43,-4.72);
    lamp(hall,i*2.82,9.18,5.3,.89);
    add(hall,cylinder(.035,.035,.92,10),brass,i*2.82,9.74,5.3);
  }
  roofAt(hall,22,16,3.95,10.75,true);
  box(hall,9,2.47,6.4,lacquer,0,14.15,0);
  box(hall,8.36,1.6,6.5,paper,0,14.37,0);
  roofAt(hall,14,10,4.53,15.38,true);
  for(let j=0;j<26;j++) {
    const a=j*Math.PI*2/26;
    const x=Math.sin(a)*14.54, z=-95+Math.cos(a)*14.54;
    add(stage,cylinder(.156,.227,.69,16),timber,x,-.36,z);
    lamp(stage,x,.44,z,.75);
  }

  // The walk surface, projecting sills, infill and ribs all use the same cross-section.
  for (const { district, z } of bridgeSites) {
    const d = districts[district];
    add(d, createBridgeDeck(), timber, 0, 0, z);
    add(d, createBridgeBeam(-.24, -.85, 6.06, .87), timber, 0, 0, z);
    for (const side of [-1, 1]) {
      const edge = z + side * 3.04;
      const beam = (top:number, bottom:number, width:number, offset:number, finish:Finish, haunch = 0) =>
        add(d,createBridgeBeam(top,bottom,width,haunch),finish,0,0,edge + offset * side);
      // Deep haunches at the banks, with a continuous lintel under both rows of columns.
      beam(.27, -.08, .58, 0, lacquer);
      beam(.54, .19, .26, 0, lacquer);
      beam(.555, .502, .31, 0, brass);
      beam(-.015, -.31, .69, 0, timber);
      beam(-.105, -.17, .06, .35, gateLight);
      beam(-.29, -.90, .41, 0, lacquer, .87);
      beam(-.31, -.38, .49, 0, brass);
      for (const [height, radius] of [[.59,.08], [1.24,.079], [1.84,.135]]) {
        add(d,createBridgeRail(height,radius),lacquer,0,0,edge);
      }
      add(d,createBridgeRail(1.964,.031),brass,0,0,edge);
      for (let i = 0; i <= 96; i++) {
        const x = -22 + i / 96 * 44, y = bridgeHeight(x);
        if (i % 6 === 0) {
          // The tenon passes through the curb. The turned foot sits on a deep, capped shoe.
          add(d,cylinder(.137,.17,2.52,20),lacquer,x,y+.82,edge);
          add(d,cylinder(.203,.251,.48,20),timber,x,y+.443,edge);
          for (const h of [.252,.648,1.39,2.048]) {
            const collar = h < .7 ? .265 : .196;
            add(d,cylinder(collar,collar+.012,.076,24),brass,x,y+h,edge);
          }
          add(d,cylinder(.255,.207,.168,20),brass,x,y+2.136,edge);
          add(d,sphere(.194,16,10),brass,x,y+2.27,edge);
          add(d,cylinder(.12,.12,.48,16),brass,x,y-.57,edge+side*.128,Math.PI/2);
          if (i % 24 === 0) {
            add(d,cylinder(.228,.166,.215,20),timber,x,y+2.392,edge);
            lamp(d,x,y+3.07,edge,.88);
          }
        } else {
          add(d,cylinder(.039,.058,1.45,8),lacquer,x,y+1.18,edge);
          if (i%2) {
            const cx = x + 44 / 192;
            add(d,bridgeRing,brass,cx,bridgeHeight(cx)+.917,edge);
          }
        }
      }
      for (const bank of [-1,1]) {
        const x = bank*14.82, h = bridgeHeight(x);
        // Paired stone cutwaters and flared bearings take the load down below water level.
        add(d,cylinder(.7,.91,h+1,32),stone,x,(h-2)/2,edge);
        add(d,cylinder(.91,.68,.48,24),timber,x,h-.98,edge);
        for (const level of [h-1.29,h-.76,-.58]) add(d,cylinder(.81,.83,.085,24),brass,x,level,edge);
        add(d,cylinder(.215,.283,2.5,24),lacquer,x,h+.25,edge);
        box(d,2.56,.45,.76,timber,x,h-.76,edge);
        add(d,cylinder(.19,.19,.12,20),brass,x,h-.76,edge+side*.4,Math.PI/2);
        const anchorZ = edge+side*.91;
        add(d,cylinder(.12,.13,1.44,16),timber,x,h-.73,anchorZ,Math.PI/2);
        lamp(d,x,h-1.35,anchorZ,.73);
      }
    }
    for (const bank of [-1,1]) {
      const landing = bridgeHeight(22)+.21;
      box(d,7.7,2.07,6.38,stone,bank*18.84,-.43,z);
      for(let step=0;step<3;step++) {
        const height=(landing-.6)*(3-step)/4;
        const x=bank*(22.2+step*.4);
        box(d,.404,height+.08,6.34,stone,x,.56+height/2,z);
        box(d,.075,.031,6.22,brass,x+bank*.162,.598+height,z);
      }
      quay.stamp(bank*19.3,z+d.position.z,7,4.95,1.52);
    }
  }
  gates.forEach(gate => add(gate, new THREE.PlaneGeometry(1.27, 2.4), signMaterials[0], 0, 14.5, 1.3));
  districts.forEach((d, k) => {
    for (let i = 0; i < 4; i++) {
      const side = i % 2 ? -1 : 1, x = side * 24.6, z = -14 - i * 15;
      if (bridgeSites.some(site => site.district === k && Math.abs(site.z-z) < 4)) continue;
      if (terraces.some(t => t.district === k && t.side === side && Math.abs(t.z-z)<10)) continue;
      const y=6.3+i%2*2.6;
      box(d,.17,y+3.2,.17,timber,x+side*.21,(y+3.2)/2,z-.15);
      box(d,1.98,.14,.55,brass,x,y+2.24,z).rotation.y=side*-.56;
      box(d,1.7,4.38,.32,timber,x,y,z).rotation.y=side*-.56;
      add(d, new THREE.PlaneGeometry(1.59,4.24), signMaterials[(k+i)%4], x-side*.096,y,z+.156,0,side*-.56);

    }
    // Catenary festoon strings cross over the water, with enough open sky between them.
    if (k === 1 || k === 3 || k === 4) for (let string = 0; string < 2; string++) {
      const z = -24 - string * 18;
      const wireHeight = (x:number) => 19 + (x/36)**2 * 5.2;
      const points = Array.from({ length: 25 }, (_, i) => {
        const x = -36 + i * 3; return new THREE.Vector3(x, wireHeight(x), z);
      });
      curveTube(d, points, .035, timber);
      for (const x of [-36,36]) {
        const height = wireHeight(x);
        add(d,cylinder(.083,.22,height,14),timber,x,height/2,z);
        add(d,cylinder(.12,.19,.39,16),brass,x,height,z);
        add(d,sphere(.141,12,8),brass,x,height+.23,z);
      }
      for (let i = 0; i < 17; i++) {
        const x=(i-8)*3.75;
        lamp(d,x,wireHeight(x)-.55,z,.81);
      }
    }
  });

  // Sewn canvas, exposed joinery, ceramic vessels and trays replace box-like stalls.
  districts.forEach((district) => {
    for (let stall = 0; stall < 6; stall++) {
      const x = (stall % 2 ? -1 : 1) * 23.5, z = -9 - stall * 10;
      if (Math.min(Math.abs(district.position.z + z + 161), Math.abs(district.position.z + z + 349)) < 18) continue;
      if (terraces.some(t => districts[t.district] === district && Math.sign(x) === t.side && z>t.z-6 && z<t.z+18)) continue;
      quay.stamp(x,z+district.position.z,4.8,3.1,1.48);
      quay.stamp(x,z+district.position.z+1.48,4.3,3.6,.74,1);
      for (const dx of [-1.7, 1.7]) for (const dz of [-.95,.95]) {
        const height=dz>0?2.84:3.28;
        add(district,cylinder(.071,.086,height,12),timber,x+dx,.6+height/2,z+dz);
        add(district,cylinder(.093,.093,.15,12),brass,x+dx,.47+height,z+dz);
      }
      box(district,3.7,.16,2.1,timber,x,1.45,z);
      box(district,3.65,.14,.14,timber,x,3.5,z-.95);
      for (let slat=0;slat<12;slat++) box(district,.26,.73,.08,timber,x-1.62+slat*.295,1,z+1.01);
      add(district,awning,marketCanvas,x,0,z);
      for(let tray=0;tray<3;tray++) {
        const tx=x-1.15+tray*1.12;
        add(district,cylinder(.5,.43,.105,24),brass,tx,1.58,z+.35);
        if(stall%2===0) {
          for(let item=0;item<6;item++) add(district,sphere(.14,10,7),item%2?plaster:brass,tx-.27+item%3*.27,1.75,z+.18+Math.floor(item/3)*.28);
        } else {
          const profile=[new THREE.Vector2(.13,0),new THREE.Vector2(.24,.09),new THREE.Vector2(.26,.32),new THREE.Vector2(.17,.44),new THREE.Vector2(.15,.5)];
          add(district,new THREE.LatheGeometry(profile,32),tray%2?plaster:trim,tx,1.62,z+.25);
          add(district,vaseRing,brass,tx,2.12,z+.25,Math.PI/2);
        }
      }
      box(district,1.25,.6,.8,timber,x+1.05,.9,z-.5);
      for(let line=0;line<4;line++) box(district,1.3,.05,.84,brass,x+1.05,.66+line*.16,z-.5);
      lamp(district,x-1.4,2.78,z+.85,.55); lamp(district,x+1.4,2.78,z+.85,.55);
    }
  });

  // Thousands of individual five-petal flowers give the canopy a fine silhouette.
  // Point sprites preserve depth while avoiding a mesh per flower or faceted pink boulders.
  const canopyPositions: number[] = [], canopyColors: number[] = [], canopySizes: number[] = [];

  const pinks = [0xffc1d5, 0xff9dc6, 0xee94c6, 0xffd8e0].map(c => new THREE.Color(c).convertLinearToSRGB());
  const treePositions = [
    [-22, -5], [22, -12], [-28, -45], [25, -82], [-22, -104],
    [27, -150], [-29, -178], [24, -244], [-25, -294], [27, -322], [-20, -379], [24, -403],[-19,-304],[-19,-320],[20,-290],[19,-333],[-22,-214],[20,-94],
  ];
  for (const [x, z] of treePositions) {
    const d = districts[Math.min(5, Math.floor(Math.abs(z) / 72))];
    const localZ = z - d.position.z;
    quay.stamp(x,z,3.5,3.4,1.3);
    quay.stamp(x-1,z-1,7.8,8.6,.65);
    const lean=Math.sign(x);
    curveTube(d,[new THREE.Vector3(x,0,localZ),new THREE.Vector3(x-.4*lean,1.45,localZ-.3),
      new THREE.Vector3(x,3.6,localZ),new THREE.Vector3(x+.66*lean,5.2,localZ+.25)],.39,timber);
    add(d,cylinder(.83,1.18,.96,24),stone,x,.87,localZ);
    add(d,treeRing,brass,x,1.36,localZ,Math.PI/2);
    for (let branch = 0; branch < 9; branch++) {
      const a = branch / 9 * Math.PI * 2 + random() * .4;
      const cx = x + Math.cos(a) * (2.7 + random() * 2.45), cy = 6.2 + random() * 4.6;
      const cz = localZ + Math.sin(a) * (2.7 + random() * 2.45);
      curveTube(d, [new THREE.Vector3(x, 3.6, localZ), new THREE.Vector3((x + cx) / 2+Math.sin(a)*.72, 4.65+Math.sin(a*1.3), (localZ + cz) / 2), new THREE.Vector3(cx, cy, cz)], .14, timber);
      for(const sign of [-1,1]){
        curveTube(d,[new THREE.Vector3(cx,cy,cz),new THREE.Vector3(cx+sign*.75,cy+.43,cz-.76),new THREE.Vector3(cx+sign*1.76,cy+.92,cz-.9)],.065,timber);
      }
      for (let j = 0; j < 390; j++) {
        const theta = random() * Math.PI * 2, phi = Math.acos(random() * 2 - 1), r = random() ** .33 * 2.84;
        canopyPositions.push(cx + Math.cos(theta) * Math.sin(phi) * r,
          cy + Math.cos(phi) * r * .63, cz + d.position.z + Math.sin(theta) * Math.sin(phi) * r);
        const tone=pinks[Math.floor(random()*pinks.length)];
        const brightness=.76+.16*Math.cos(phi)+.115*(cy-8)/2;
        canopyColors.push(tone.r*brightness,tone.g*brightness,tone.b*brightness);
        canopySizes.push(.15+random()*.39);
      }
    }
  }
  group.updateMatrixWorld(true);
  gates.forEach(gate => {
    for (let i = 0; i <= 24; i++) {
      const u = i / 12 - 1;
      const p = new THREE.Vector3(u * 12.15, 17.65 + 1.35 * u ** 4, 1.04).applyMatrix4(gate.matrixWorld);
      glow(p.x, p.y, p.z, 0xffd797, 1.05);
    }
  });
  const footprints = new Map<THREE.Object3D, THREE.Box3>();
  const q = new THREE.Quaternion(), boxBounds = new THREE.Box3(), size = new THREE.Vector3();
  // Structural elements share whole-city batches. Only fine joinery and
  // small fixtures use district-local buffers and a short draw distance.
  const batches = Array.from({length: 7}, () => new Map<Finish, typeof parts>());
  for (const part of parts) {
    const { parent, geometry, matrixWorld, material, position, scale, rotation, glowSize } = part;
    matrixWorld.compose(position, q.setFromEuler(rotation), scale).premultiply(parent.matrixWorld);
    if (glowSize) {
      const p = matrixWorld.elements;
      glow(p[12],p[13],p[14],0xffbb87,glowSize);
    }
    partBounds(part, boxBounds).getSize(size);
    if (parent.name === 'LayeredPagoda' || parent.name === 'LanternTownhouse') {
      const bounds = footprints.get(parent) ?? new THREE.Box3();
      footprints.set(parent, bounds.union(boxBounds));
    }
    const extent = Math.max(size.x, size.y, size.z);
    const structural = material === paper || material === gateLight ||
      // Rooftop finials, long pendant strings and bridge posts complete the
      // skyline. Their silhouettes would otherwise detach from the lights.
      (material === brass && boxBounds.min.y > 13 && geometry instanceof THREE.CylinderGeometry) ||
      (material === lacquer && size.y > 1.2 && size.y < 2.2 && Math.abs(position.x) <= 16) ||
      (material === timber && geometry instanceof THREE.TubeGeometry && size.x > 22) ||
      extent > 22 || (extent > 3.5 && material !== marketCanvas &&
        !(geometry instanceof THREE.TubeGeometry) &&
        (material === roof || Math.min(size.x, size.y, size.z) > .26 || geometry === cube));
    const district = structural ? 6 : THREE.MathUtils.clamp(Math.floor(-(boxBounds.max.z + boxBounds.min.z) / 144), 0, 5);
    const batch = batches[district];
    const list = batch.get(material) ?? [];
    list.push(part);
    batch.set(material, list);
  }
  const streets: Street[] = [];
  batches.forEach((batch, district) => batch.forEach((list, slot) => {
    // Wood, plaster, metal and stone use world-space shader coordinates.
    const textured = slot === roof || slot === lanternPaper || slot === paper || slot === marketCanvas ||
      slot === 'moon' || slot === 'dream' || slot === 'flowers' || slot === 'music';
    streets.push({ slot, district, buffer: packStreet(list, districts[district]?.position.z ?? 0, textured) });
  }));
  return {
    streets, gateFoundations,
    buildingBounds: [...footprints.values()].map(b => ({ min: b.min.toArray(), max: b.max.toArray() })),
    quay: quay.texture.image.data as Uint8Array,
    canopyPositions: new Float32Array(canopyPositions), canopyColors: new Float32Array(canopyColors),
    canopySizes: new Float32Array(canopySizes), lanterns, glowColors, glowSizes,
  };
}

export type CityData = ReturnType<typeof bakeCity>;
