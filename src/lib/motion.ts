import {
  animate,
  type AnimationPlaybackControlsWithThen,
  type DOMKeyframesDefinition,
  type ValueAnimationTransition,
} from 'motion'

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

/**
 * Motion v15 spring presets tuned for physics-driven UI without cheap fade-ins.
 * Default transitions are critically damped (bounce: 0); subtle bounce is reserved
 * for dropdown menus, popovers, chip springs, and shortlist micro-feedback.
 */
export const MOTION = {
  crisp: { type: 'spring', visualDuration: 0.28, bounce: 0 } as ValueAnimationTransition,
  snappy: { type: 'spring', visualDuration: 0.2, bounce: 0 } as ValueAnimationTransition,
  popover: { type: 'spring', visualDuration: 0.3, bounce: 0.18 } as ValueAnimationTransition,
  sheet: { type: 'spring', visualDuration: 0.36, bounce: 0 } as ValueAnimationTransition,
  row: { type: 'spring', visualDuration: 0.28, bounce: 0 } as ValueAnimationTransition,
  heart: { type: 'spring', visualDuration: 0.34, bounce: 0.24 } as ValueAnimationTransition,
} as const

const activeControls = new WeakMap<Element, AnimationPlaybackControlsWithThen>()

/** Cancel-safe Motion spring helper to prevent mid-flight animation glitches. */
export function springTo(
  el: Element | null | undefined,
  keyframes: DOMKeyframesDefinition,
  preset: ValueAnimationTransition = MOTION.crisp,
  extra: ValueAnimationTransition = {},
): AnimationPlaybackControlsWithThen | null {
  if (!el) return null
  activeControls.get(el)?.stop()
  const options: ValueAnimationTransition = prefersReducedMotion()
    ? { duration: 0.01 }
    : { ...preset, ...extra }
  const controls = animate(el, keyframes, options)
  activeControls.set(el, controls)
  controls.then(
    () => {
      if (activeControls.get(el) === controls) activeControls.delete(el)
    },
    () => {
      if (activeControls.get(el) === controls) activeControls.delete(el)
    },
  )
  return controls
}

/** Attach tactile spring press feedback to a button/pill element. */
export function pressSpring(el: HTMLElement | null | undefined, pressed: boolean): void {
  if (!el || prefersReducedMotion()) return
  springTo(el, { scale: pressed ? 0.965 : 1 }, MOTION.snappy)
}
