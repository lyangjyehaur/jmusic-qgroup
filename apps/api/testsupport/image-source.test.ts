import { execFileSync } from 'node:child_process';
import { copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname,join,resolve } from 'node:path';
import { afterEach,it,expect } from 'vitest';
import { parse } from '@babel/parser';
import { prepareImage } from '../../../tools/rebuild/prepare-image';
const roots:string[]=[];afterEach(()=>{for(const path of roots.splice(0))rmSync(path,{recursive:true,force:true});});
it('includes every invoked build tool and its local imports in the image COPY and context allowlist',()=>{
 const dockerfile=readFileSync('deploy/unified.Dockerfile','utf8');
 const allowed=new Set(readFileSync('deploy/unified.Dockerfile.dockerignore','utf8').split('\n').filter(line=>line.startsWith('!')).map(line=>line.slice(1)));
 const copied=new Set([...dockerfile.matchAll(/^COPY (.+)$/gm)].flatMap(match=>match[1]!.split(/\s+/).slice(0,-1)).filter(path=>!path.startsWith('--')));
 const scripts=JSON.parse(readFileSync('package.json','utf8')).scripts as Record<string,string>;
 const visited=new Set<string>();
 const tool=(path:string)=>{
  if(visited.has(path))return;visited.add(path);
  expect(copied.has(path)||[...copied].some(prefix=>prefix.endsWith('/')&&path.startsWith(prefix)),path+' is not copied into the image').toBe(true);
  expect(allowed.has(path)||[...allowed].some(prefix=>prefix.endsWith('/**')&&path.startsWith(prefix.slice(0,-2))),path+' is excluded from the build context').toBe(true);
  if(path.endsWith('.json'))return;
  const source=readFileSync(path,'utf8');
  for(const item of parse(source,{sourceType:'module',plugins:['typescript']}).program.body){
   if(item.type!=='ImportDeclaration'&&item.type!=='ExportNamedDeclaration'&&item.type!=='ExportAllDeclaration')continue;
   const name=item.source?.value;if(!name?.startsWith('.'))continue;
   const base=resolve(dirname(path),name),found=[base,base+'.ts',base+'.mjs'].find(existsSync);
   expect(found,name+' does not resolve').toBeDefined();
   tool(found!.slice(process.cwd().length+1));
  }
 };
 const script=(name:string)=>{
  const source=scripts[name]!;expect(source,name).toBeDefined();
  for(const match of source.matchAll(/npm run ([\w:-]+)/g))script(match[1]!);
  for(const match of source.matchAll(/(?:node|tsx) (tools\/[^\s]+)/g))tool(match[1]!);
 };
 script('build:rebuild');for(const path of copied)if(path.startsWith('tools/'))tool(path);
});
function setup(){const area=mkdtempSync(join(tmpdir(),'qgroup-source-')),root=join(area,'repo');roots.push(area);mkdirSync(join(root,'deploy'),{recursive:true});const git=(...args:string[])=>execFileSync('git',['-C',root,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();git('init','-b','main');git('config','user.name','Synthetic Source');git('config','user.email','fixture@example.invalid');writeFileSync(join(root,'deploy/unified.Dockerfile'),'FROM scratch\n');copyFileSync('deploy/check_release_source.py',join(root,'deploy/check_release_source.py'));writeFileSync(join(root,'tracked'),'original source');writeFileSync(join(root,'.gitignore'),'ignored\n');git('add','.');git('commit','-m','synthetic main');const main=git('rev-parse','HEAD');git('checkout','-b','codex/fixture');writeFileSync(join(root,'tracked'),'feature source');git('commit','-am','synthetic feature');const feature=git('rev-parse','HEAD');execFileSync('git',['clone','--bare',root,join(area,'remote.git')],{stdio:'ignore'});git('remote','add','origin',join(area,'remote.git'));return {root,area,git,main,feature};}
it('archives only the specified commit, excludes ignored local data, and atomically refuses dirty trees and existing outputs',()=>{
 const s=setup();writeFileSync(join(s.root,'ignored'),'PRIVATE_LOCAL_STATE');const result=prepareImage({root:s.root,commit:s.main,output:join(s.area,'candidate'),purpose:'rehearsal'});expect(readFileSync(join(result.context,'tracked'),'utf8')).toBe('original source');expect(existsSync(join(result.context,'ignored'))).toBe(false);expect(existsSync(join(result.context,'.git'))).toBe(false);expect(JSON.parse(readFileSync(join(result.context,'release-source.json'),'utf8'))).toMatchObject({commit:s.main,source:'rehearsal'});expect(result.releaseEligible).toBe(false);
 expect(()=>prepareImage({root:s.root,commit:s.main,output:result.context,purpose:'rehearsal'})).toThrow();for(const commit of ['main','HEAD',s.main.slice(0,8)])expect(()=>prepareImage({root:s.root,commit,output:join(s.area,'rejected'),purpose:'rehearsal'})).toThrow();writeFileSync(join(s.root,'tracked'),'uncommitted');expect(()=>prepareImage({root:s.root,commit:s.feature,output:join(s.area,'dirty'),purpose:'rehearsal'})).toThrow();expect(existsSync(join(s.area,'dirty'))).toBe(false);
});
it('runs the required fresh origin/main source check for release archives and rejects an unmerged feature commit',()=>{
 const s=setup();expect(()=>prepareImage({root:s.root,commit:s.feature,output:join(s.area,'unmerged'),purpose:'release'})).toThrow();expect(existsSync(join(s.area,'unmerged'))).toBe(false);expect(prepareImage({root:s.root,commit:s.main,output:join(s.area,'approved'),purpose:'release'}).source).toMatchObject({source:'origin-main',commit:s.main});
});
