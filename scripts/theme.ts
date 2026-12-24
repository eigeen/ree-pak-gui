// Writes `theme.json` from `themes/reepak.ts`: the library's compiled palette plus the app's own roles.
// Run with `bun scripts/theme.ts` after changing the theme (Bun runs the TypeScript as it is).
import { appRoles, reepak, textSizes } from "../themes/reepak";

const { cssVars } = reepak.theme;
const theme = {
  ...reepak.theme,
  cssVars: { ...cssVars, theme: { ...cssVars.theme, ...textSizes }, light: { ...cssVars.light, ...appRoles.light }, dark: { ...cssVars.dark, ...appRoles.dark } },
};
await Bun.write(new URL("../theme.json", import.meta.url), `${JSON.stringify(theme, null, 2)}\n`);
