import { preferredUiTarget } from './ui-version-preference';
import { readAppearancePreferences } from './appearance-storage';
declare const __INITIAL_THEME_PALETTES__: Record<string, Record<string, string>>;
declare const __INITIAL_THEME_BG_PROPERTY__: string;

// Initialize before module evaluation. The site's CSP forbids dynamic code;
// Zod supports this pre-import setting to use its existing runtime parser.
const validationGlobal = globalThis as typeof globalThis & { __zod_globalConfig?: { jitless?: boolean } };
validationGlobal.__zod_globalConfig ??= {};
validationGlobal.__zod_globalConfig.jitless = true;

const value = readAppearancePreferences(() => localStorage).value;
const theme = value.theme === 'system' ? matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light' : value.theme;
const root = document.documentElement;
// The classic bootstrap runs before the body and the application's modules.
root.dataset.initialBeta = String(/^\/(?:g\/[^/]+\/)?beta(?:\/|$)/.test(location.pathname) || !!preferredUiTarget());
root.dataset.theme = theme; root.dataset.preset = value.preset; root.dataset.density = value.density;
const palette = __INITIAL_THEME_PALETTES__[theme + ':' + value.preset]!;
for (const [property, color] of Object.entries(palette)) root.style.setProperty(property, color);
document.querySelector('meta[name="theme-color"]')?.setAttribute('content', palette[__INITIAL_THEME_BG_PROPERTY__]!);
