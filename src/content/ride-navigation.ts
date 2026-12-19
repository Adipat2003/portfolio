export type RideExtent = { rideTop: number; rideHeight: number; viewportHeight: number };

/** Inactivity before the ride settles at the nearest stop of the current leg. */
export const RIDE_IDLE_MS = 1000;
/** Document scroll and train progress align over this sweep. */
export const RIDE_SETTLE_MS = 450;

const TERMINAL_START = .84;
const TERMINAL_END = .92;

/** Time-based settling produces the same camera response at every refresh rate. */
export function motionEase(elapsed: number, reducedMotion: boolean, responseMs = 180): number {
  return reducedMotion ? 1 : 1 - Math.exp(-Math.min(100, Math.max(0, elapsed)) / responseMs);
}

/** Advance a critically damped spring without crossing the scroll target. */
export function springRide(
  { progress, velocity }: { progress: number; velocity: number },
  target: number,
  elapsed: number,
) {
  const seconds = Math.min(100, Math.max(0, elapsed)) / 1000;
  const frequency = 22;
  const gap = progress - target;
  const swing = velocity + frequency * gap;
  const decay = Math.exp(-frequency * seconds);
  const remaining = (gap + swing * seconds) * decay;
  if (Math.abs(remaining) < .000005 || remaining * gap <= 0) {
    return { progress: target, velocity: 0 };
  }
  return {
    progress: target + remaining,
    velocity: (velocity - frequency * swing * seconds) * decay,
  };
}

export function ridePhaseAtProgress(progress: number, stopCount: number): number {
  if (progress <= TERMINAL_START) return (progress / TERMINAL_START) * stopCount;
  if (progress <= TERMINAL_END) return stopCount;
  return Math.min(stopCount + 1, stopCount + (progress - TERMINAL_END) / (1 - TERMINAL_END));
}

/**
 * Monotonic ease-in-out for the settle sweep: scroll and train share one
 * curve, so a CSS smooth scroll and a scene tween cannot compete.
 */
export function settleEase(elapsed: number): number {
	const t = Math.min(1, Math.max(0, elapsed));
	return t < .5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t);
}

/**
 * The nearest of the current leg's two stop endpoints. The opening scene and
 * the terminal reading area stay free, an exact tie falls to the last travel
 * direction, and a stop already parked is its own target.
 */
export function rideSettleTarget(phase: number, stopCount: number, direction = 0): number | null {
	if (!(phase >= 1) || phase >= stopCount) return null;
	if (Number.isInteger(phase)) return phase;
	const lower = Math.floor(phase);
	const upper = lower + 1;
	const near = phase - lower;
	if (Math.abs(near - .5) < 1e-9) return direction < 0 ? lower : upper;
	return near < .5 ? lower : upper;
}

/** Stop positions follow the scene's progress warp, not uniform phase spacing. */
export function ridePhaseOffset({ rideTop, rideHeight, viewportHeight, target, stopCount }: RideExtent & { target: number; stopCount: number }): number {
  const terminalMiddle = (TERMINAL_START + TERMINAL_END) / 2;
  const progress = target === stopCount ? terminalMiddle
    : target < stopCount ? (target / stopCount) * TERMINAL_START
    : Math.min(.94, TERMINAL_END + (target - stopCount) * .02);
  return rideTop + progress * Math.max(0, rideHeight - viewportHeight);
}

export function rideSkipOffset({ rideTop, rideHeight }: Pick<RideExtent, "rideTop" | "rideHeight">): number {
  return rideTop + rideHeight + 8;
}

/** Camera animation handles the glide; the browser must acknowledge taps now. */
export function jumpInstantly(top: number, scrollTo: (options: ScrollToOptions) => void): void {
  scrollTo({ top, behavior: "instant" });
}
