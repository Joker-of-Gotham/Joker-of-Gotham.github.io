import { describe, expect, it } from 'vitest';
import { canalDrift } from '../../src/lib/observatory/camera-director';
import { skiffPose } from '../../src/lib/observatory/canal-motion';
import { readingProgress, sampleReadingPose } from '../../src/lib/observatory/composition';
import { createRiverLanterns } from '../../src/lib/observatory/river-lanterns';
import { calculateAbsoluteScrollProgress } from '../../src/lib/observatory/timeline';

describe('continuous motion on the canal', () => {
  it('resolves rounded scroll offsets at fractional viewport stops in either direction', () => {
    const centers = Array.from({ length: 6 }, (_, i) => 422 + i * 844 * 1.3);
    centers.forEach((center, index) => {
      expect(calculateAbsoluteScrollProgress(centers, Math.round(center))).toBe(index);
    });
    expect(calculateAbsoluteScrollProgress(centers, centers[1] - 1)).toBeLessThan(1);
    expect(calculateAbsoluteScrollProgress(centers, centers[1] + 1)).toBeGreaterThan(1);
  });

  it('keeps both lanes clear of the gate foundations through long visits and loop boundaries', () => {
    for (const time of [-.01, 0, 51.99, 52.01, 365, 2300, 3679, 86400]) {
      for (let index = 0; index < 12; index++) {
        const boat = skiffPose(index, time);
        const next = skiffPose(index, time + .001);
        const ahead = skiffPose((index + 2) % 12, time);
        const separation = Math.abs(ahead.z - boat.z);
        const dz = (next.z - boat.z + 810) % 540 - 270;
        expect(Math.min(separation, 540 - separation)).toBeCloseTo(90, 7);
        expect(Math.abs(boat.x)).toBeLessThanOrEqual(5.56);
        expect(Math.sign(boat.x)).toBe(index % 2 ? -1 : 1);
        expect(boat.z).toBeGreaterThanOrEqual(-460);
        expect(boat.z).toBeLessThanOrEqual(80);
        expect((next.x - boat.x) / dz).toBeCloseTo(Math.tan(boat.yaw), 4);
        expect(Math.cos(boat.yaw) * dz).toBeGreaterThan(0);
      }
    }
  });

  it('keeps drifting lanterns outside the boat lanes and clear of both torii', () => {
    const lamps = createRiverLanterns({ value: 0 }, { value: 0 });
    const data = lamps.instanceMatrix.array;
    for (let i = 0; i < data.length; i += 16) {
      const x = Math.abs(data[i + 12]), z = data[i + 14];
      expect(x - .24 - .47 * data[i + 5]).toBeGreaterThan(6.55);
      if (Math.abs(z + 25) < 5 || Math.abs(z + 400) < 5) expect(x).toBeGreaterThanOrEqual(12);
    }
    lamps.dispose();
    lamps.geometry.dispose();
    lamps.material.dispose();
  });

  it('reduces the idle drift on narrow screens and while travelling', () => {
    expect(canalDrift(0, 0, 0)).toEqual({x:0, y:0, z:0, roll:0});
    const limits = {x:.56, y:.18, z:.5, roll:.0017};
    for (let t = 1; t <= 160; t++) {
      const idle = canalDrift(t, 0, 0);
      const portrait = canalDrift(t, 0, 1);
      const travelling = canalDrift(t, -3, 0);
      for (const axis of Object.keys(limits) as (keyof typeof limits)[]) {
        expect(Math.abs(idle[axis])).toBeLessThanOrEqual(limits[axis]);
        expect(Math.abs(portrait[axis])).toBeCloseTo(Math.abs(idle[axis]) * .42);
        expect(Math.abs(travelling[axis])).toBeLessThanOrEqual(Math.abs(idle[axis]) * .15);
      }
    }
  });

  it.each([30, 60, 120])('settles one readable caption without displacing the camera at %i fps', fps => {
    for (const position of [.49, .5, 1.51, 2.499, 3.77, 4.5]) {
      let caption = readingProgress(position, 1.4, NaN, 1 / fps);
      expect(caption).toBe(position);
      for (let frame = 0; frame < fps / 2; frame++) {
        caption = readingProgress(position, 0, caption, 1 / fps);
      }
      const poses = Array.from({length: 6}, (_, index) => sampleReadingPose(caption - index));
      expect(poses.filter(p => p.opacity > 0)).toHaveLength(1);
      expect(poses[Math.round(position)].opacity).toBe(1);
    }
  });
});
