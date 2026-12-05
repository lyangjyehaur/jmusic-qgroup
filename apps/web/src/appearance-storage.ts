export type AppearancePreferences = {
  theme: 'system' | 'light' | 'dark'; wallpapers: boolean;
  preset: 'gunju' | 'pink' | 'blue' | 'yellow'; density: 'comfortable' | 'default' | 'compact';
};
export const appearanceStorageKey = 'qgroup:appearance:v1';
const defaults: AppearancePreferences = { theme: 'system', wallpapers: true, preset: 'pink', density: 'comfortable' };

/** Shared by the small pre-paint script and React. Failed reads never rewrite storage. */
export function parseAppearancePreferences(input: unknown): AppearancePreferences {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Invalid appearance preferences');
  const value = input as Record<string, unknown>;
  if (Object.keys(value).some(key => !['theme', 'wallpapers', 'preset', 'density'].includes(key))
    || typeof value.theme !== 'string' || !['system', 'light', 'dark'].includes(value.theme) || typeof value.wallpapers !== 'boolean'
    || value.preset !== undefined && (typeof value.preset !== 'string' || !['gunju', 'pink', 'blue', 'yellow'].includes(value.preset))
    || value.density !== undefined && (typeof value.density !== 'string' || !['comfortable', 'default', 'compact'].includes(value.density))) throw Error('Invalid appearance preferences');
  return { theme: value.theme as AppearancePreferences['theme'], wallpapers: value.wallpapers,
    preset: (value.preset ?? defaults.preset) as AppearancePreferences['preset'], density: (value.density ?? defaults.density) as AppearancePreferences['density'] };
}
export function readAppearancePreferences(storage: () => Pick<Storage, 'getItem'>) {
  try {
    const source = storage(), raw = source.getItem(appearanceStorageKey);
    if (raw) return { value: parseAppearancePreferences(JSON.parse(raw)), error: false };
    const theme = source.getItem('jpm.theme'), wall = source.getItem('jpm.wall');
    return { value: { ...defaults, theme: theme === 'dark' || theme === 'light' ? theme : 'system', wallpapers: wall !== 'off' } as AppearancePreferences, error: false };
  } catch { return { value: { ...defaults }, error: true }; }
}
