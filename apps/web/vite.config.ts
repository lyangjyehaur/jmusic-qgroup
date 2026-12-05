import { pwaBuild } from './pwa-build.ts';
import { uiLanguage } from './ui-language.ts';
import { staticCompression } from './static-compression.ts';
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { breakpointCSS } from './breakpoint-css.ts';
import { vendorStyles } from './vendor-styles.ts';
import { initialShell } from './initial-shell.ts';
import { compatibleMedia, frontendCSSTarget } from './css-compatibility.ts';
import { frontendBudget } from './frontend-budget.ts';
import { schemaInitializers } from './schema-initializers.ts';
import { applicationPreload } from './application-preload.ts';
const legacyDirectories = ['../../ui/', '../../music_site/', '../../public/'].map(path => fileURLToPath(new URL(path, import.meta.url)));
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  css: { postcss: { plugins: [breakpointCSS()] } },
  plugins: [schemaInitializers(),initialShell(),vendorStyles(),uiLanguage(),applicationPreload(),pwaBuild(),compatibleMedia(),frontendBudget(),staticCompression(),{ name: 'reject-legacy-ui-runtime', generateBundle() {
    for (const id of this.getModuleIds()) {
      if (legacyDirectories.some(directory => id.startsWith(directory)) || id.includes('/html-react-parser/')) this.error(`Legacy runtime import is forbidden in the unified app: ${id}`);
    }
  } }],
  build: { outDir: '../../.rebuild-dist/web', emptyOutDir: true, cssTarget: frontendCSSTarget, rolldownOptions: {
    onwarn(warning, defaultHandler) {
      // This application is entirely client rendered, without an RSC boundary.
      if (warning.code === 'MODULE_LEVEL_DIRECTIVE' && warning.message.includes('use client')) return;
      if (warning.code === 'INEFFECTIVE_DYNAMIC_IMPORT') throw Error(warning.message);
      defaultHandler(warning);
    },
  } },
  server: { host: '127.0.0.1', port: 5080, strictPort: true, proxy: { '/api': 'http://127.0.0.1:5081', '/auth/qq/callback': 'http://127.0.0.1:5081' } },
});
