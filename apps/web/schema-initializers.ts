import { parse } from '@babel/parser';
import type { Plugin } from 'vite';

/** Zod builders allocate schemas; unused declarations need not allocate them.
 * Only declaration initializers are annotated. Parse calls and callbacks keep
 * their effects, and every referenced validator still runs unchanged. */
export function schemaInitializers(): Plugin {
  return {
    name: 'schema-initializers', enforce: 'pre',
    transform(source, id) {
      if (!id.includes('/packages/contracts/src/') || !id.endsWith('.ts')) return;
      const ast = parse(source, { sourceType: 'module', plugins: ['typescript'] });
      const positions: number[] = [];
      const schemas = new Set<string>();
      const factories = new Set<string>(['z']);
      for (const statement of ast.program.body) if (statement.type === 'ImportDeclaration') {
        for (const item of statement.specifiers) {
          if (statement.source.value === 'zod') factories.add(item.local.name);
          else if (/^[A-Z]/.test(item.local.name)) schemas.add(item.local.name);
        }
      }
      const rootName = (node:any):string|undefined => node?.type === 'Identifier' ? node.name : node?.type === 'MemberExpression' ? rootName(node.object) : node?.type === 'CallExpression' ? rootName(node.callee) : undefined;
      const builder = (node:any) => {
        if (node?.type !== 'CallExpression') return false;
        const root = rootName(node.callee), property = node.callee?.property?.name;
        if (['parse','safeParse','parseAsync','safeParseAsync'].includes(property)) return false;
        return !!root && (factories.has(root) || schemas.has(root) || root === 'Object' && property === 'freeze');
      };
      const visit = (node: any) => {
        if (!node || typeof node !== 'object') return;
        // Builders inside refinements/default factories execute during parsing.
        if (/Function|Method/.test(node.type ?? '')) return;
        if (builder(node) && node.start != null) positions.push(node.start);
        for (const [key, value] of Object.entries(node)) {
          if (['loc', 'start', 'end', 'extra'].includes(key)) continue;
          if (Array.isArray(value)) value.forEach(visit); else visit(value);
        }
      };
      for (const statement of ast.program.body) {
        const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
        if (declaration?.type === 'VariableDeclaration') for (const item of declaration.declarations) {
          if (builder(item.init) && item.id.type === 'Identifier') schemas.add(item.id.name);
          visit(item.init);
        }
      }
      if (!positions.length) return;
      let code = source;
      for (const position of [...new Set(positions)].sort((a, b) => b - a)) code = code.slice(0, position) + '/* @__PURE__ */' + code.slice(position);
      return { code, map: null };
    },
  };
}
