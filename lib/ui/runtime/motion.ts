/**
 * Motion timings, springs, enter presets, transitions and animated-value helpers.
 *
 * Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.
 */
import type {
  AnimatedValue,
  Easing as EasingCurve,
  MotionSpec as NshMotionSpec,
  ViewStyle,
} from "nsh";
import { computed, createAnimatedValue, Easing, effect, reduceMotion } from "nsh";

import { resolveTransitionShader } from "../effects";
import {
  EASING_BEZIERS,
  type MotionSpringSpec,
  type SpringRole,
  type ThemeSwitchKind,
  type TimingSpec,
} from "../schema";
import { activeSpec, cache } from "./state";

/** Timing curve configuration ready for NSH `animate()` or CSS transitions. */
export interface Timing {
  readonly duration: number;
  readonly timingFunction: EasingCurve;
}

export const EASINGS: Record<keyof typeof EASING_BEZIERS, EasingCurve> = {
  "out-cubic": Easing.out(Easing.cubic),
  "in-cubic": Easing.in(Easing.cubic),
  "in-out-cubic": Easing.inOut(Easing.cubic),
  standard: Easing.bezier(0.2, 0, 0, 1),
  "emphasized-decelerate": Easing.bezier(0.05, 0.7, 0.1, 1),
  "emphasized-accelerate": Easing.bezier(0.3, 0, 0.8, 0.15),
  decelerate: Easing.bezier(0, 0, 0, 1),
  accelerate: Easing.bezier(1, 0, 1, 1),
  "point-to-point": Easing.bezier(0.55, 0.55, 0, 1),
  "ease-out": Easing.bezier(0, 0, 0.58, 1),
  "ease-in": Easing.bezier(0.42, 0, 1, 1),
  "ease-in-out": Easing.bezier(0.42, 0, 0.58, 1),
  linear: Easing.bezier(0, 0, 1, 1),
  "out-quint": Easing.bezier(0.22, 1, 0.36, 1),
};

/** A timing as a CSS transition of `properties`. */
function cssTransition(properties: string, spec: TimingSpec): ViewStyle {
  const [x1, y1, x2, y2] = EASING_BEZIERS[spec.easing];
  return {
    transitionProperty: properties,
    transitionDuration: spec.duration,
    transitionTimingFunction: `cubic-bezier(${x1}, ${y1}, ${x2}, ${y2})`,
  };
}

function resolveTiming(spec: TimingSpec): Timing {
  return {
    duration: spec.duration,
    timingFunction: EASINGS[spec.easing],
  };
}

const motionRole = (read: () => TimingSpec): Timing => {
  const current = computed(() => resolveTiming(read()));
  return {
    get duration() {
      return current().duration;
    },
    get timingFunction() {
      return current().timingFunction;
    },
  };
};

export type MotionPresetName = "popoverEnter" | "dialogEnter";
export type EnterSide = "top" | "bottom" | "left" | "right";

/**
 * The spring a preset asks for. `true` is `motion.spring`; a role is that named spring,
 * falling back to `motion.spring` when the role is unset. Reduced motion asks for none.
 */
function resolveSpringSetting(
  setting: boolean | SpringRole | undefined,
): MotionSpringSpec | undefined {
  if (!setting || reduceMotion()) return undefined;
  if (setting === true) return activeSpec().motion.spring;
  return motion.springOf(setting);
}

/**
 * One preset as an NSH `MotionSpec`: the enter, or with `exit` the same keyframes run backwards on
 * the preset's exit timing and without a spring.
 */
function presetSpec(
  name: MotionPresetName,
  options: { readonly side?: EnterSide; readonly distance?: number } | undefined,
  exit: boolean,
): NshMotionSpec {
  const p = motion.preset(name);
  if (reduceMotion()) {
    return { duration: 0, keyframes: { opacity: [1, 1] } };
  }
  const distance = options?.distance ?? (p.fromY !== 0 ? Math.abs(p.fromY) : 0);
  const side = options?.side ?? (p.fromY < 0 ? "top" : "bottom");
  const away =
    options?.side !== undefined
      ? side === "top" || side === "left"
        ? distance
        : -distance
      : p.fromY !== 0
        ? p.fromY
        : -distance;
  const axis = side === "top" || side === "bottom" ? "translateY" : "translateX";
  const frames = <T extends number>(from: T, to: number): [number, number] =>
    exit ? [to, from] : [from, to];
  const timing = exit ? p.exit : p.timing;
  return {
    duration: timing.duration,
    easing: timing.timingFunction,
    ...(!exit && p.spring ? { spring: p.spring } : {}),
    keyframes: {
      opacity: frames(0, 1),
      ...(p.fromScale === 1 ? {} : { scale: frames(p.fromScale, 1) }),
      ...(away === 0 ? {} : { [axis]: frames(away, 0) }),
    },
  };
}

/** Motion timing channels, optional spring, CSS transition helper, and enter/indicator presets. */
export const motion = {
  fast: motionRole(() => activeSpec().motion.fast),
  default: motionRole(() => activeSpec().motion.default),
  slow: motionRole(() => activeSpec().motion.slow),
  state: motionRole(() => activeSpec().motion.state),
  get spring(): MotionSpringSpec | undefined {
    return activeSpec().motion.spring;
  },
  /** Named spring, or `motion.spring` when the role is omitted or that role is unset. */
  springOf(role?: SpringRole): MotionSpringSpec | undefined {
    const spec = activeSpec().motion;
    if (role && spec.springs?.[role]) return spec.springs[role];
    return spec.spring;
  },
  /** NSH `transitionTimingFunction: spring(...)`. Mass 1 (the default) is omitted. */
  springCss(spring: MotionSpringSpec): `spring(${string})` {
    if (spring.mass === undefined || spring.mass === 1) {
      return `spring(${spring.stiffness}, ${spring.damping})`;
    }
    return `spring(${spring.stiffness}, ${spring.damping}, ${spring.mass})`;
  },
  /** Resolved reveal spring (`presets.reveal`), or `undefined` when the theme asks for none. */
  get revealSpring(): MotionSpringSpec | undefined {
    return resolveSpringSetting(activeSpec().motion.presets.reveal?.spring);
  },
  /** Resolved press spring (`presets.press`), or `undefined` when the theme asks for none. */
  get pressSpring(): MotionSpringSpec | undefined {
    return resolveSpringSetting(activeSpec().motion.presets.press?.spring);
  },
  preset(name: MotionPresetName) {
    const m = activeSpec().motion;
    const p = m.presets[name];
    const reduced = reduceMotion();
    return {
      fromScale: reduced ? 1 : p.fromScale,
      fromY: reduced ? 0 : p.fromY,
      /** Blur radius in points the preset starts from (`0` for none). NSH has no blur channel, so the surface applies it as `filter`. */
      fromBlur: reduced ? 0 : (p.fromBlur ?? 0),
      role: p.timing,
      /** Timing role the exit plays on: `fast` when the preset asks for it, else the enter's own. */
      exitRole: p.exitTiming === "fast" ? ("fast" as const) : p.timing,
      timing: motion[p.timing],
      /** The exit's timing: the preset's own `exit`, else its exit role's. */
      exit: "exit" in p && p.exit ? resolveTiming(p.exit) : motion[p.exitTiming === "fast" ? "fast" : p.timing],
      spring: resolveSpringSetting(p.spring),
    };
  },
  /** Build an NSH `MotionSpec` from a named theme enter preset, honoring `reduceMotion()` and `spring`. */
  enterSpec(
    name: MotionPresetName,
    options?: { readonly side?: EnterSide; readonly distance?: number },
  ): NshMotionSpec {
    return presetSpec(name, options, false);
  },
  /**
   * The exit of a preset: the enter run backwards on the preset's exit timing, with no spring (a
   * spring settles slowly, and a leaving surface should be gone quickly).
   */
  exitSpec(
    name: MotionPresetName,
    options?: { readonly side?: EnterSide; readonly distance?: number },
  ): NshMotionSpec {
    return presetSpec(name, options, true);
  },
  /**
   * A surface's exit as a CSS transition of `properties`, for the look it has while it goes (a popup's
   * ending style): the preset's `exit` timing, else its exit role's. None with reduced motion.
   */
  exitTransition(name: MotionPresetName, properties: string): ViewStyle {
    if (reduceMotion()) return { transitionProperty: "none" };
    const m = activeSpec().motion;
    const p = m.presets[name];
    const exit = "exit" in p ? p.exit : undefined;
    return cssTransition(properties, exit ?? m[p.exitTiming === "fast" ? "fast" : p.timing]);
  },
  /** Timing & optional spring used when switch/tab/segmented indicators glide between states. */
  get indicatorGlide(): { readonly timing: Timing; readonly spring: MotionSpringSpec | undefined } {
    const g = activeSpec().motion.presets.indicatorGlide;
    return {
      timing: motion[g.timing],
      spring: resolveSpringSetting(g.spring),
    };
  },
  /** Transition policy when switching runtime themes (`selectTheme`). */
  get themeSwitch(): {
    readonly kind: ThemeSwitchKind;
    readonly duration: number;
    readonly shader: string | null;
  } {
    if (reduceMotion()) return { kind: "none", duration: 0, shader: null };
    const sw = activeSpec().motion.presets.themeSwitch;
    return {
      kind: sw.kind,
      duration: sw.duration,
      shader: resolveTransitionShader(sw.kind),
    };
  },
  transition(
    properties: string,
    role: "state" | "fast" | "default" | "slow" = "state",
    spring?: MotionSpringSpec,
  ): ViewStyle {
    if (reduceMotion()) return { transitionProperty: "none" };
    const m = cache();
    const key = spring
      ? `${properties}|spring:${spring.stiffness}:${spring.damping}:${spring.mass ?? 1}`
      : `${properties}|${role}`;
    const cached = m.transitions.get(key);
    if (cached !== undefined) return cached;
    let out: ViewStyle;
    if (spring) {
      out = {
        transitionProperty: properties,
        transitionTimingFunction: motion.springCss(spring),
      };
    } else {
      out = cssTransition(properties, activeSpec().motion[role]);
    }
    m.transitions.set(key, out);
    return out;
  },
};

/** Drive `AnimatedValue` toward `to` over `config` (`spring` takes precedence when provided; lands immediately if `reduceMotion()`). */
export function animate(
  value: AnimatedValue,
  to: number,
  config: Timing & { readonly spring?: MotionSpringSpec } = motion.default,
): Promise<{ finished: boolean }> {
  if (reduceMotion()) {
    value.set(to);
    return Promise.resolve({ finished: true });
  }
  if (config.spring) {
    return value.spring(to, config.spring);
  }
  return value.timing(to, { duration: config.duration, easing: config.timingFunction });
}

/** Reactive animated value that transitions whenever `target()` changes discreetly. */
export function follow(target: () => number, config: Timing = motion.fast): AnimatedValue {
  const initial = target();
  const v = createAnimatedValue(initial);
  let shown = initial;
  effect(() => {
    const next = target();
    if (next === shown) return;
    shown = next;
    void animate(v, next, config);
  });
  return v;
}
