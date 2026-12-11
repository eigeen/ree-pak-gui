/**
 * The sparse theme merge (`docs/theme.md`): one spec merged onto another, key by key, with the
 * values that describe one thing replaced as a whole.
 *
 * `defineTheme` folds a theme's own L2 fields with it, and `expandParadigm` folds the patches of a
 * theme's L1 axes. There is one implementation so the two cannot drift.
 */

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Material and surface-texture specs replace as a whole so a patch cannot leave a half-merged
 * material. A material is recognised by a channel key no other spec has (`tintAlpha` alone is not
 * one: `tokens.tintAlpha` shares it).
 */
const isMaterialOrEffect = (v: Record<string, unknown>): boolean =>
  ("preset" in v && typeof v.preset === "string") ||
  "backdrop" in v ||
  "sheen" in v ||
  "grain" in v ||
  "optics" in v ||
  ("kind" in v && (v.kind === "specular-rim" || v.kind === "paper-grain"));

/**
 * A value `mergeSpec` replaces as a whole rather than descending into: a colour reference, a tint,
 * a surface face, a timing pair, a spring, a material, or a texture.
 */
export const isAtomicThemeValue = (v: Record<string, unknown>): boolean =>
  isMaterialOrEffect(v) ||
  ("color" in v &&
    typeof v.color === "string" &&
    "alpha" in v &&
    Object.keys(v).every((k) => k === "color" || k === "alpha")) ||
  ("tint" in v && typeof v.tint === "string") ||
  ("surface" in v && typeof v.surface === "string" && Object.keys(v).length === 1) ||
  ("duration" in v && typeof v.duration === "number" && "easing" in v) ||
  ("stiffness" in v && typeof v.stiffness === "number" && "damping" in v);

/**
 * Merge a sparse `patch` onto `base`. `undefined` keeps the base, `null` and non-objects replace
 * it, and an atomic value on either side wins from the patch.
 */
export function mergeSpec<T>(base: T, patch: unknown): T {
  if (patch === undefined) return base;
  if (patch === null || typeof patch !== "object" || Array.isArray(patch)) return patch as T;
  if (!isPlainObject(base) || !isPlainObject(patch)) return patch as T;
  if (isAtomicThemeValue(patch) || isAtomicThemeValue(base)) return patch as T;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    out[k] = k in base ? mergeSpec(base[k], v) : v;
  }
  return out as T;
}
