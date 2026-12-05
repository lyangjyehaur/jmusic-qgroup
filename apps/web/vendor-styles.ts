import { build, transform } from 'esbuild';
import { createHash } from 'node:crypto';
import postcss from 'postcss';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { frontendCSSTarget } from './css-compatibility';

/** Remove only hashed selectors unreachable from every route. */
export function retainVendorStyles(source: string, classes: ReadonlySet<string>) {
  const root = postcss.parse(source);
  root.walkRules(rule => {
    if (rule.parent?.type === 'atrule' && /keyframes$/.test(rule.parent.name)) return;
    const selectors = rule.selectors.filter(selector => {
      const names = [...selector.matchAll(/\.(_[\w-]+)/g)].map(match => match[1]!);
      return !names.length || names.some(name => classes.has(name));
    });
    if (selectors.length) rule.selectors = selectors;
    else rule.remove();
  });
  root.walkAtRules(rule => { if (rule.nodes && !rule.nodes.length) rule.remove(); });
  return root.toString();
}

/** Initial rules retain global tokens and animations. Lazy rules are disjoint,
 * including hover, disabled and responsive states of every reachable control. */
export function splitVendorStyles(source: string, initial: ReadonlySet<string>, all: ReadonlySet<string>) {
  const reachable = postcss.parse(retainVendorStyles(source, all));
  const roots = [reachable.clone(), reachable.clone()];
  roots.forEach((root, index) => {
    root.walkRules(rule => {
      if (rule.parent?.type === 'atrule' && /keyframes$/.test(rule.parent.name)) { if (index) rule.remove(); return; }
      const selectors = rule.selectors.filter(selector => {
        const names = [...selector.matchAll(/\.(_[\w-]+)/g)].map(match => match[1]!);
        const eager = !names.length || names.some(name => initial.has(name));
        return index ? !eager : eager;
      });
      if (selectors.length) rule.selectors = selectors; else rule.remove();
    });
    root.walkAtRules(rule => {
      if (index && (!rule.nodes || rule.name === 'font-face')) rule.remove();
      else if (rule.nodes && !rule.nodes.length) rule.remove();
    });
  });
  return { initial: roots[0]!.toString(), pages: roots[1]!.toString() };
}

export function vendorStyles(): Plugin {
  let styles: ReturnType<typeof splitVendorStyles>, isBuild = false, shellPath = '';
  const vendorSource = () => readFileSync(fileURLToPath(new URL('../../node_modules/yahha-ui/dist/style.css', import.meta.url)), 'utf8');
  const virtual = 'virtual:qgroup-vendor-pages.css', resolved = '\0' + virtual;
  async function inventory(eager: boolean) {
    const result = await build({
      // The activities page is preloaded at startup but evaluated separately.
      // Its visible controls still require their styles in the initial shell.
      entryPoints: ['src/main.tsx', ...(eager ? ['src/kimi-activities.tsx'] : [])].map(path=>fileURLToPath(new URL(path,import.meta.url))),
      outdir: 'style-inventory',
      tsconfig: fileURLToPath(new URL('../../tsconfig.rebuild.json', import.meta.url)),
      bundle: true, write: false, platform: 'browser', format: 'esm',
      target: 'es2022', treeShaking: true, loader: { '.css': 'empty' },
      define: { 'process.env.NODE_ENV': '"production"' },
      plugins: [{ name: 'style-inventory-boundaries', setup(builder) {
        builder.onResolve({ filter: /.*/ }, args => {
          if (args.path.startsWith('virtual:') || eager && args.kind === 'dynamic-import') return { path: args.path, external: true };
        });
      } }],
    });
    const classes = new Set(result.outputFiles.flatMap(file => [...file.text.matchAll(/\b_[A-Za-z][\w-]*_[A-Za-z0-9]+_\d+\b/g)].map(match => match[0])));
    if (classes.size < 20) throw Error('Vendor class inventory is incomplete');
    return classes;
  }
  return {
    name: 'retain-reachable-vendor-styles', enforce: 'pre',
    configResolved(config) { isBuild = config.command === 'build'; },
    async buildStart() {
      if (!isBuild) return;
      const [initial, all] = await Promise.all([inventory(true), inventory(false)]);
      styles = splitVendorStyles(vendorSource(), initial, all);
      const shell = (await transform(styles.initial, { loader: 'css', minify: true, target: frontendCSSTarget })).code;
      shellPath = '/assets/vendor-shell-' + createHash('sha256').update(shell).digest('hex').slice(0, 16) + '.css';
      this.emitFile({ type: 'asset', fileName: shellPath.slice(1), source: shell });
    },
    resolveId(id) { if (id === virtual) return resolved; },
    load(id) { if (id === resolved) return isBuild ? styles.pages : vendorSource(); },
    transformIndexHtml() { return [{ tag: 'link', attrs: { rel: 'stylesheet', href: isBuild ? shellPath : '/__vendor-shell.css', 'data-vendor-shell': '' }, injectTo: 'head-prepend' }]; },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.url !== '/__vendor-shell.css') return next();
        response.setHeader('Content-Type', 'text/css'); response.end(vendorSource());
      });
    },
  };
}
