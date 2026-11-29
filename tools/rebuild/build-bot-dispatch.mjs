import { build } from 'esbuild';
import { readFileSync } from 'node:fs';

/** Build separately loadable abbreviation code and reject eager dictionary loads. */
export async function buildBotDispatch({outdir='.rebuild-dist/bot',logLevel='info'}={}){
  const pkg=JSON.parse(readFileSync(new URL('../../package.json',import.meta.url),'utf8'));
  const result=await build({tsconfig:'tsconfig.rebuild.json',entryPoints:{dispatch:'apps/bot/src/dispatch-service.ts','dispatch-task':'apps/bot/src/dispatch-task.ts'},outdir,
    outExtension:{'.js':'.mjs'},chunkNames:'dispatch-chunks/[name]-[hash]',splitting:true,
    bundle:true,platform:'node',format:'esm',external:Object.keys(pkg.dependencies),metafile:true,logLevel});
  for(const path of Object.keys(result.metafile.inputs)){
    if(path.includes('/testsupport/')||path.endsWith('.test.ts')||path.endsWith('/start.ts')||path.startsWith('qgroup_bot/'))throw Error(`Invalid dependency in bot dispatch bundle: ${path}`);
  }
  const eager=new Set();
  function visit(path){
    if(eager.has(path))return;eager.add(path);
    for(const entry of result.metafile.outputs[path].imports)if(!entry.external&&entry.kind!=='dynamic-import')visit(entry.path);
  }
  for(const [path,output] of Object.entries(result.metafile.outputs))if(output.entryPoint==='apps/bot/src/dispatch-task.ts')visit(path);
  if(!eager.size)throw Error('Bot dispatch worker output is missing');
  const forbidden=/\/(?:dispatch-abbreviations|word-mask|abbreviations|abbreviation-delivery)\.ts$|apps\/bot\/assets\/.*\.json$/;
  for(const path of eager)for(const input of Object.keys(result.metafile.outputs[path].inputs)){
    if(forbidden.test(input))throw Error(`Public bot worker eagerly loads abbreviation data: ${input}`);
  }
  return result;
}
