import * as THREE from 'three';
import { expect, it } from 'vitest';
import { packStreet, streetGeometry } from '../../src/lib/observatory/district-batch';

it('keeps long quays at both ends of a district and drops only fully hidden spans', () => {
  const base = new THREE.BoxGeometry(.5, 1, 160);
  base.translate(0, 0, -80);
  const part = { geometry: base, matrixWorld: new THREE.Matrix4().makeTranslation(15, 0, -360) };
  const { geometry, trim } = streetGeometry(packStreet([part], -360));
  for (const z of [-268, -360, -462, -517, -420, -332]) {
    expect(trim(z, 100)).toBe(true);
    expect(geometry.drawRange.count).toBe(base.index?.count);
  }
  expect(trim(-550, 100)).toBe(false);
  expect(trim(-255, 100)).toBe(false);
  expect(geometry.drawRange.count).toBe(0);
});

it('packs positions and inverse-transpose normals without changing curved surfaces', () => {
  const geometry = new THREE.SphereGeometry(1, 20, 14);
  const matrixWorld = new THREE.Matrix4().compose(new THREE.Vector3(6,4,-90),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(.42,.53,-.88)), new THREE.Vector3(.38,1.67,2.1));
  const result = streetGeometry(packStreet([{geometry, matrixWorld}], -72)).geometry;
  const source = geometry.clone().applyMatrix4(matrixWorld).translate(0,0,72);
  for (const name of ['position', 'normal', 'uv']) {
    const a = source.getAttribute(name), b = result.getAttribute(name);
    for (let i=0; i<a.count; i++) {
      expect(a.getX(i)).toBeCloseTo(b.getX(i), 4);
      expect(a.getY(i)).toBeCloseTo(b.getY(i), 4);
      if (name !== 'uv') expect(a.getZ(i)).toBeCloseTo(b.getZ(i), 4);
    }
  }
  expect(result.index?.array).toEqual(geometry.index?.array);
});
