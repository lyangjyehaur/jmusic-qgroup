import type { Plugin } from 'vite';

/** Fetch the initial application graph with the renderer, then evaluate it in
 * the bootstrap's next task. These are the bundler's actual static dependencies,
 * not page-based manual chunks or speculative route loads. */
export function applicationPreload(): Plugin {
  return { name: 'application-preload', apply: 'build', generateBundle: {order:'post',handler(_options, bundle) {
    const application = Object.values(bundle).find(file => file.type === 'chunk' && file.facadeModuleId?.replaceAll('\\','/').endsWith('/src/main.tsx'));
    if (!application || application.type !== 'chunk') this.error('Missing initial application chunk');
    const seen = new Set<string>(), css = new Set<string>();
    const visit = (name:string) => {
      if (seen.has(name)) return;
      const file = bundle[name];
      if (!file || file.type !== 'chunk') this.error('Missing initial application dependency: '+name);
      seen.add(name);
      for (const path of (file as typeof file & {viteMetadata?:{importedCss?:Set<string>}}).viteMetadata?.importedCss ?? []) css.add(path);
      file.imports.forEach(visit);
    };
    visit(application.fileName);
    for (const suffix of ['/src/interface-runtime.ts','/src/validation-runtime.ts','/src/http-bindings/core.generated.ts','/src/kimi-activities.tsx']) {
      const target = Object.values(bundle).find(file=>file.type==='chunk' && file.facadeModuleId?.replaceAll('\\','/').endsWith(suffix));
      if (!target || target.type !== 'chunk') this.error('Missing initial deferred dependency: '+suffix);
      visit(target.fileName);
    }
    const html = bundle['index.html'];
    if (!html || html.type !== 'asset') this.error('Missing initial application HTML');
    const source = String(html.source);
    const links = [...seen].filter(name=>!source.includes('href="/'+name+'"')).map(name=>`<link rel="modulepreload" crossorigin href="/${name}">`);
    links.push(...[...css].filter(name=>!source.includes('href="/'+name+'"')).map(name=>`<link rel="stylesheet" crossorigin href="/${name}">`));
    html.source = source.replace('</head>',links.join('\n')+'</head>');
  } } };
}
