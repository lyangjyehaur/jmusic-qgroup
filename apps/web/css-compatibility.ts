import postcss from 'postcss';
import type { Plugin } from 'vite';

// Vite's default CSS target permits range queries, which iOS <16.4 ignores.
// Retain width breakpoints understood by older iPhone embedded browsers.
export const frontendCSSTarget = ['safari15.4', 'chrome100', 'firefox91'];

export function assertCompatibleMedia(source: string, filename: string) {
  postcss.parse(source, { from: filename }).walkAtRules('media', rule => {
    if (/[<>]=?|\(--app-[\w-]+\)/.test(rule.params)) {
      throw rule.error('Responsive CSS must use expanded min/max media queries');
    }
  });
}

export function compatibleMedia(): Plugin {
  return {
    name: 'verify-responsive-css-compatibility',
    generateBundle: { order: 'post', handler(_options, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type !== 'asset') continue;
        const source = String(file.source);
        if (file.fileName.endsWith('.css')) assertCompatibleMedia(source, file.fileName);
        if (file.fileName.endsWith('.html')) {
          for (const match of source.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) assertCompatibleMedia(match[1]!, file.fileName);
        }
      }
    } },
  };
}
