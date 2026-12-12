/**
 * Theme v7 runtime entry: the public reader for colors, shape, metrics, surfaces, feedback, motion
 * and control recipes (`docs/theme.md`). The sections live in `runtime/`.
 *
 * Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.
 */
import type { DynamicSurfaceUniforms, ResolvedSurfaceEffect, SurfaceUniforms } from "./effects";

export type { DynamicSurfaceUniforms, ResolvedSurfaceEffect, SurfaceUniforms };

export type {
  AnyColorKey,
  AppTheme,
  ColorExpr,
  CoreColorKey,
  DecorativeMaterialId,
  EdgeSpec,
  ElevationScale,
  FaceExpr,
  MaterialBackdrop,
  MaterialFill,
  MaterialGrain,
  MaterialNative,
  MaterialPresetId,
  MaterialSpec,
  SheenSpec,
  GradientSpec,
  GradientStop,
  Mode,
  ModeOrFlat,
  MotionSpringSpec,
  SpringRole,
  SlotCorner,
  SlotSize,
  FoundationMaterialKind,
  LiquidGlassOpticsSpec,
  SurfaceMaterial,
  SurfaceRimSpec,
  SurfaceRole,
  SurfaceSample,
  SurfaceSpec,
  SurfaceTextureKind,
  SurfaceTextureSpec,
  ThemeSpec,
  ThemeSwitchKind,
  Tiered,
  TimingSpec,
  ToneColorKey,
  TypeRole,
} from "./schema";

export {
  SURFACE_SHADERS,
  TRANSITION_SHADERS,
  frameUniforms,
  parseCssColorToRgba,
  resolveGrainEffect,
  resolveMaterialEffect,
  resolveSurfaceEffect,
  resolveTransitionShader,
} from "./effects";
export { CAPSULE_CORNER, CAPSULE_RADIUS, resolveFrameCorners, type FrameCorners } from "./corners";
export { isLens, resolveMaterial, type ResolvedMaterial } from "./materials";

/** L1 axes. `defineTheme` expands them and does not store them on `ThemeSpec`. */
export type {
  ParadigmDensity,
  ParadigmElevation,
  ParadigmFeedback,
  ParadigmMaterial,
  ParadigmMotion,
  ParadigmPatch,
  ParadigmPhysics,
  ParadigmShape,
  ParadigmStroke,
  ThemeParadigm,
} from "./paradigm";
export { expandParadigm, FOUNDATIONS, MATERIAL_SETS } from "./paradigm";

export {
  activeSpec,
  activeTheme,
  currentTheme,
  isDark,
  backdropAvailable,
  selectTheme,
  terminal,
  TERMINAL_COLUMN,
  TERMINAL_GAP,
  TERMINAL_ROW,
  tier,
} from "./runtime/state";

export {
  alpha,
  chart,
  colors,
  identityColor,
  pairedInk,
  resolveColor,
  tints,
  type Tone,
  toneColor,
  toneTint,
} from "./runtime/colors";

export {
  buttonCorner,
  controlHeight,
  cornerCurve,
  font,
  header,
  hitTarget,
  iconSize,
  metrics,
  rounded,
  shape,
  stroke,
} from "./runtime/metrics";

export {
  EDGE_WIDTH,
  compileSurfaceLayer,
  faceColor,
  fillStyle,
  insetEdge,
  isMaterialSurface,
  nestedSurface,
  outerEdge,
  type PlatformMaterialProps,
  type ResolvedFace,
  type ResolvedSurface,
  resolveFaceExpr,
  surface,
  surfaceBody,
  type SurfaceOptions,
  surfaceBorderWidth,
  surfaceHasEdgeLine,
  surfaceIsTranslucent,
  surfaceShadow,
} from "./runtime/surfaces";

export { animate, EASINGS, follow, motion, type Timing } from "./runtime/motion";

export { windowChrome } from "./runtime/platform-chrome";

export {
  feedback,
  HALO_ALPHA,
  press,
  RING_SEPARATOR,
  type FocusRingOptions,
  type FocusRingValues,
} from "./runtime/feedback";

export {
  control,
  type ResolvedChoiceEdge,
  type ResolvedControlMap,
  type ResolvedEdge,
  type ResolvedSwitchEdge,
} from "./runtime/controls";
