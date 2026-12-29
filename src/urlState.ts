import type { NavMode, ViewState } from './types';

const VALID_MODES: NavMode[] = ['explore', 'walk', 'flyover'];

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function encodeViewHash(state: ViewState): string {
  const parts = [
    round1(state.x),
    round1(state.y),
    round1(state.z),
    round1(state.tx),
    round1(state.ty),
    round1(state.tz),
    state.mode,
    Math.round(state.hour * 100) / 100,
    state.afterRain ? 1 : 0,
  ];
  return `#v/${parts.join(',')}`;
}

export function decodeViewHash(hash: string): ViewState | null {
  if (!hash.startsWith('#v/')) return null;
  const parts = hash.slice(3).split(',');
  if (parts.length !== 9) return null;

  const nums = parts.slice(0, 6).map(Number);
  const mode = parts[6] as NavMode;
  const hour = Number(parts[7]);
  const rain = parts[8];

  if (nums.some((n) => !Number.isFinite(n))) return null;
  if (!VALID_MODES.includes(mode)) return null;
  if (!Number.isFinite(hour) || hour < 0 || hour > 24) return null;
  if (rain !== '0' && rain !== '1') return null;

  return {
    x: nums[0],
    y: nums[1],
    z: nums[2],
    tx: nums[3],
    ty: nums[4],
    tz: nums[5],
    mode,
    hour,
    afterRain: rain === '1',
  };
}
