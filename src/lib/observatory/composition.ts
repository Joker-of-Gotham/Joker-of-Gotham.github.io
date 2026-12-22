const clamp = (n: number) => Math.min(1, Math.max(0, n));
const ease = (n: number) => { const t = clamp(n); return t * t * (3 - 2 * t); };

export function sampleReadingPose(distance: number) {
  const t = clamp((Math.abs(distance) - .2) / .3);
  return { opacity: 1 - ease(t), offset: Math.sign(distance) * t * t };
}

// At rest a visitor may have stopped exactly halfway between two chapters.
// Finish bringing the closer caption into focus without moving the scrollbar.
export function readingProgress(progress: number, velocity: number, previous: number, dt: number) {
  const nearest = Math.round(progress);
  const follow = ease((Math.abs(velocity) - .035) / .48);
  const target = progress + (nearest - progress) * (1 - follow);
  if (!Number.isFinite(previous) || Math.abs(target - previous) < .0002) return target;
  return target + (previous - target) * Math.exp(-(11 + 26 * follow) * dt);
}
