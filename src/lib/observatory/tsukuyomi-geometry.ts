import * as THREE from "three";

export const bridgeSites = [
  { district: 2, z: -17 }, { district: 4, z: -61 }
] as const;
export const bridgeHeight = (x: number) => .85 + 3.2 * Math.cos(x * Math.PI / 44);

/** Split the bank at the two bridge landings. The end posts meet the arch stringers. */
export function quayRuns(district: number): [number, number][] {
  const crossing = bridgeSites.find(site => site.district === district);
  const end = district === 5 ? -164 : -76;
  return crossing ? [[-4, crossing.z + 3.09], [crossing.z - 3.09, end]] : [[-4, end]];
}

/** The deck, underlighting and handrails share this exact arch, including at the abutments. */
export function createBridgeBeam(top: number, bottom: number, width: number, haunch = 0) {
  const deck = new THREE.BoxGeometry(44, 1, width, 144, 1, 1);
  const position = deck.getAttribute("position");
  for (let i=0; i<position.count; i++) {
    const x = position.getX(i);
    const lowerEdge = bottom - haunch * (x / 16) ** 4;
    position.setY(i, bridgeHeight(x) + (position.getY(i) > 0 ? top : lowerEdge));
  }
  deck.computeVertexNormals();
  return deck;
}

export function createBridgeDeck() {
  return createBridgeBeam(.21, -.26, 6.4);
}

export function createBridgeRail(offset: number, radius: number) {
  const points = Array.from({length:49}, (_,i) => {
    const x = 44 * (i / 48 - .5);
    return new THREE.Vector3(x,bridgeHeight(x)+offset,0);
  });
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),144,radius,12,false);
}

/** A single length of cloth curls over the front pole. The hem and main sheet share their seam. */
export function createMarketAwning() {
  const fabric = new THREE.PlaneGeometry(4.5, 1, 72, 22);
  const vertices = fabric.getAttribute("position");
  const uv = fabric.getAttribute("uv");
  for (let i=0;i<vertices.count;i++) {
    const u=uv.getX(i), v=1-uv.getY(i);
    const t=Math.min(1, v/.72), fold=Math.max(0,(v-.72)/.28);
    const pleat=Math.cos(u*16*Math.PI);
    const hem=.51-.105*pleat;
    const sag=.19*Math.sin(Math.PI*u)+.18*Math.sin(Math.PI*t);
    const y=4.06-.49*t-sag+.052*pleat-hem*fold**1.52;
    const z=-1.49+2.78*t+.15*Math.sin(fold*2.22)+fold*(.048*pleat-.08);
    vertices.setXYZ(i,vertices.getX(i),y,z);
  }
  fabric.computeVertexNormals();
  return fabric;
}

/** Curved hipped roof with a long ridge, lifted eaves and a solid fascia. */
export function createTsukuyomiRoof(width: number, depth: number, rise: number, resolution = 1) {
  // Both axes need a centre sample so the ridge cap rests on the roof at every LOD.
  const nx = Math.max(2, 2 * Math.round(8 * resolution)), nz = Math.max(2, 2 * Math.round(6 * resolution));
  const positions: number[] = [], uv: number[] = [], indices: number[] = [];
  const stride = (nx + 1) * (nz + 1);
  for (let layer = 0; layer < 2; layer++) {
    for (let z = 0; z <= nz; z++) for (let x = 0; x <= nx; x++) {
      const u = x / nx * 2 - 1, v = z / nz * 2 - 1;
      positions.push(u * width / 2, roofHeight(u, v, rise) - layer * .2, v * depth / 2);
      uv.push(x / nx, z / nz);
      if (z < nz && x < nx) {
        const a = layer * stride + z * (nx + 1) + x, b = a + 1, c = a + nx + 1, d = c + 1;
        if (layer === 0) indices.push(a, c, b, b, c, d);
        else indices.push(a, b, c, b, d, c);
      }
    }
  }
  const perimeter: number[] = [];
  for (let x = 0; x < nx; x++) perimeter.push(x);
  for (let z = 0; z < nz; z++) perimeter.push(z * (nx + 1) + nx);
  for (let x = nx; x > 0; x--) perimeter.push(nz * (nx + 1) + x);
  for (let z = nz; z > 0; z--) perimeter.push(z * (nx + 1));
  perimeter.forEach((a, i) => { const b = perimeter[(i + 1) % perimeter.length]; indices.push(a, b, a + stride, b, b + stride, a + stride); });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices); geometry.computeVertexNormals(); geometry.computeBoundingSphere();
  return geometry;
}

export function roofHeight(u: number, v: number, rise: number) {
  const t = Math.max(Math.abs(v), Math.max(0, Math.abs(u) - .34) / .66);
  const edge = Math.max(Math.abs(u), Math.abs(v));
  return rise * Math.pow(Math.max(0, 1 - t), 1.42) + Math.pow(edge, 6) * (.21 + Math.pow(Math.abs(u * v), 2.4) * 1.16);
}

/** Rounded curved lintel, used for the torii's characteristic upturned silhouette. */
export function createToriiLintel(width: number, height: number, depth: number, curvature: number) {
  const shape = new THREE.Shape();
  const y = (x: number) => curvature * (x / (width / 2)) ** 4;
  shape.moveTo(-width / 2, y(-width / 2));
  for (let i = 1; i <= 32; i++) { const x = -width / 2 + i / 32 * width; shape.lineTo(x, y(x)); }
  for (let i = 32; i >= 0; i--) { const x = -width / 2 + i / 32 * width; shape.lineTo(x, y(x) + height); }
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth, steps: 1, bevelEnabled: true, bevelSegments: 2, bevelSize: .07, bevelThickness: .07, curveSegments: 16 });
  g.translate(0, 0, -depth / 2);
  return g;
}

/** Long-finned sky koi, authored head first along +X. UV.y above one identifies a fin. */
export function createLuminousFish() {
  const positions: number[] = [], uv: number[] = [], indices: number[] = [];
  const surface = (length: number, width: number, fin: boolean, sample: (s: number, v: number) => number[]) => {
    const base = positions.length / 3;
    for (let row=0; row<=length; row++) for (let col=0; col<=width; col++) {
      const s=row/length, v=col/width;
      positions.push(...sample(s,v));
      uv.push(s,fin ? v+2 : v);
      const i=base+row*(width+1)+col;
      if (row<length && col<width) indices.push(i,i+1,i+width+1,i+1,i+width+2,i+width+1);
    }
  };
  surface(20,12,false,(s,v)=>{
    const r=Math.sqrt(Math.sin(Math.PI*s))*(1.47-1.24*s)+.185*s;
    const a=v*Math.PI*2;
    return [1.46-2.78*s,.44*r*Math.cos(a)+.07*Math.sin(s*5.),.31*r*Math.sin(a)];
  });
  for(const side of [-1,1]) {
    surface(12,6,true,(s,v)=>[
      -1.12-s*(.96+v*.82), side*(.05*v+s*v*.84+.16*Math.sin(s*3.6))-.05,.085*s*Math.sin(s*7.+v*3.)
    ]);
    surface(10,5,true,(s,v)=>[
      .64-s*(1.14+.64*v), -.09-.46*s*v-.19*Math.sin(s*3.), side*(.24+.51*s*v)
    ]);
  }
  surface(12,4,true,(s,v)=>[.46-1.66*s,.43*(1.-s)+.17+v*.32*Math.sin(s*Math.PI),v*.09]);
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
