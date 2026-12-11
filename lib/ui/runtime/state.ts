/**
 * The active theme and the per-theme memo tables every runtime module derives from.
 *
 * Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.
 */
import type { Theme, ViewStyle } from "nsh";
import {
  colorScheme,
  computed,
  pixelRatio,
  platform,
  reduceMotion,
  setTheme,
  shadersAvailable,
  signal,
} from "nsh";

import { presetTheme } from "../preset";
import type {
  AppTheme,
  ElevationScale,
  ModeOrFlat,
  SurfaceLayer,
  SurfaceRole,
  SurfaceSpec,
  ThemeSpec,
  TieredOrFlat,
} from "../schema";
import type { ResolvedControlMap } from "./controls";
import type { ElevationLevel, ResolvedSurface } from "./surfaces";

/** Terminal idiom metrics (`16x8` character grid points). */
export const terminal = platform.idiom === "terminal";
export const TERMINAL_ROW = 16;
export const TERMINAL_COLUMN = 8;
export const TERMINAL_GAP = 24;

/** Active input tier fixed for the run: `"pointer"` on desktop, `"touch"` elsewhere. */
export const tier: "pointer" | "touch" = platform.desktop ? "pointer" : "touch";

const BLURRING_OS: ReadonlySet<string> = new Set(["ios", "macos", "windows", "linux", "web"]);

/** The Android API level that blurs: `blur()` and `backdropFilter` need API 31 (Android 12). */
const ANDROID_BLUR_API = 31;

/**
 * Whether the OS blurs what is behind a view (`backdropFilter`). Android does from API 31 (Android 12;
 * there `version` is the API level). Below that, with an unknown version (`"0"` headless), or on an
 * OS this library does not know, a material draws its fill at `fallbackOpacity`.
 * Without the GPU an OS that does blur still draws a material's CSS channels as they are.
 */
export function backdropAvailable(
  os: string = platform.os,
  version: string = platform.version,
): boolean {
  if (os === "android") return Number.parseInt(version, 10) >= ANDROID_BLUR_API;
  return BLURRING_OS.has(os);
}

/** Reactive dark-mode flag. */
export const isDark = () => colorScheme() !== "light";

const selected = signal<AppTheme | null>(null);

/** Active runtime `AppTheme` (`selectTheme`), or the build-time preset when `null`. */
export const activeTheme = (): AppTheme => selected() ?? presetTheme;

/** Active `ThemeSpec` (reactive). */
export const activeSpec = (): ThemeSpec => activeTheme().spec;

/** Switch the active theme at runtime (`null` restores the build-time preset). */
export function selectTheme(theme: AppTheme | null): void {
  setTheme(theme ? (theme.theme as unknown as Theme) : null);
  selected.set(theme);
}

/** Current runtime theme ID, or `null` when showing the build-time preset. */
export function currentTheme(): string | null {
  const theme = selected();
  return theme === null ? null : theme.id;
}

/**
 * Everything a derived theme value depends on besides the spec: the selected theme, the light/dark
 * scheme, reduced motion, and the screen's density (a stroke is resolved to whole device pixels, so
 * moving the window to another screen redraws it). The epoch carries all five as one number, so a
 * getter reads one signal to stay subscribed and knows when its memo tables are stale. Deriving a
 * theme value costs a full surface compile plus color resolution; a committed tree reads thousands
 * of them per switch, so each is computed once per theme instead of once per read.
 */
let epochs = 0;
const epoch = computed(() => {
  void selected();
  void colorScheme();
  void reduceMotion();
  void shadersAvailable();
  void pixelRatio();
  return ++epochs;
});

/** Resolved controls by slot, typed per slot so `control()` needs no assertion. */
type CachedControls = { [K in keyof ResolvedControlMap]?: ResolvedControlMap[K] };

interface Memo {
  readonly tokens: Map<string, unknown>;
  readonly aliases: Map<string, string>;
  readonly colors: Map<string, string | null>;
  readonly tints: Map<string, string>;
  readonly charts: Map<number, string>;
  readonly surfaces: Map<SurfaceRole, ResolvedSurface>;
  readonly bodies: Map<SurfaceRole, ResolvedSurface>;
  readonly materialSurfaces: Map<string, ResolvedSurface>;
  readonly shadows: Map<SurfaceRole, ViewStyle["boxShadow"]>;
  readonly edgeFlags: Map<SurfaceRole, boolean>;
  readonly translucentFlags: Map<SurfaceRole, boolean>;
  readonly layers: WeakMap<SurfaceLayer, ResolvedSurface>;
  readonly merged: WeakMap<SurfaceSpec, SurfaceLayer>;
  readonly controls: CachedControls;
  readonly washes: Map<string, ViewStyle>;
  readonly elevations: Map<ElevationLevel, string>;
  readonly transitions: Map<string, ViewStyle>;
  scale?: ElevationScale;
}

const newMemo = (): Memo => ({
  tokens: new Map(),
  aliases: new Map(),
  colors: new Map(),
  tints: new Map(),
  charts: new Map(),
  surfaces: new Map(),
  bodies: new Map(),
  materialSurfaces: new Map(),
  shadows: new Map(),
  edgeFlags: new Map(),
  translucentFlags: new Map(),
  layers: new WeakMap(),
  merged: new WeakMap(),
  controls: {},
  washes: new Map(),
  elevations: new Map(),
  transitions: new Map(),
});

let memo: Memo = newMemo();
let memoEpoch = -1;

/** Memo tables for the active theme, empty again after a theme, appearance, or motion change. */
export function cache(): Memo {
  const current = epoch();
  if (current !== memoEpoch) {
    memoEpoch = current;
    memo = newMemo();
  }
  return memo;
}

/** The active appearance of a value written either once or per appearance. */
export function readMode<T>(val: ModeOrFlat<T>): T {
  if (typeof val === "object" && val !== null && "light" in val && "dark" in val) {
    return isDark() ? val.dark : val.light;
  }
  return val as T;
}

/** The active input tier's value, written either once or per tier. */
export function readTiered<T>(val: TieredOrFlat<T>): T {
  if (typeof val === "object" && val !== null && "pointer" in val && "touch" in val) {
    return val[tier];
  }
  return val as T;
}
