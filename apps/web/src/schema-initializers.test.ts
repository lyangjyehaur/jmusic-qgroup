import { expect, it } from 'vitest';
import { schemaInitializers } from '../schema-initializers';

async function annotate(source:string) {
  const transform = schemaInitializers().transform as (this:unknown, source:string,id:string)=>{code:string}|undefined;
  return transform.call({}, source, '/project/packages/contracts/src/example.ts')?.code ?? source;
}
it('annotates unused builders while keeping parsing, refinements and unknown effects intact', async () => {
  const code = await annotate(`import {z} from 'zod';\nconst Schema=z.string().trim();\nconst Other=Schema.refine(value=>check(value));\nconst parsed=Schema.parse(input);\nconst external=fetch('/private');`);
  expect(code).toContain('/* @__PURE__ */z.string()');
  expect(code).toContain('/* @__PURE__ */Schema.refine');
  expect(code).toContain('value=>check(value)');
  expect(code).toContain('const parsed=Schema.parse(input)');
  expect(code).toContain("const external=fetch('/private')");
});
it('does not annotate request validation inside function bodies', async () => {
  const source = `import {z} from 'zod';export function validate(value:unknown){const schema=z.string();return schema.parse(value);}`;
  expect(await annotate(source)).toBe(source);
});
