import {expect,it} from 'vitest';
import {execFileSync} from 'node:child_process';
import {fstatSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {withPrivateStdin} from './private-stdin';
it.each([300*1024,2*1024*1024])('delivers %i bytes and EOF through private unlinked stdin, preserving UTF-8 and binary bytes',size=>{
 const bytes=Buffer.concat([Buffer.from('原始\u0000輸入\n'),Buffer.alloc(size,173)]),expected=createHash('sha256').update(bytes).digest('hex');let held=-1;
 const result=withPrivateStdin(bytes,fd=>{
  held=fd;const stat=fstatSync(fd);expect(stat.isFile()).toBe(true);expect(stat.mode&0o777).toBe(0o600);expect(stat.nlink).toBe(0);
  return JSON.parse(execFileSync('python3',['-I','-c',"import hashlib,json,os,stat,sys\ns=os.fstat(0);assert stat.S_ISREG(s.st_mode) and s.st_nlink==0\nb=sys.stdin.buffer.read();print(json.dumps(dict(size=len(b),sha256=hashlib.sha256(b).hexdigest())))"],{stdio:[fd,'pipe','pipe'],encoding:'utf8',timeout:5000}));
 });
 expect(result).toEqual({size:bytes.length,sha256:expected});expect(()=>fstatSync(held)).toThrow();
});
it('closes the private descriptor on child rejection and preserves the caller deadline',()=>{
 let failed=-1,timed=-1;
 expect(()=>withPrivateStdin('synthetic',fd=>{failed=fd;return execFileSync('python3',['-I','-c','import sys;sys.exit(7)'],{stdio:[fd,'pipe','pipe'],timeout:1000});})).toThrow();expect(()=>fstatSync(failed)).toThrow();
 try{withPrivateStdin('synthetic',fd=>{timed=fd;return execFileSync('python3',['-I','-c','import time;time.sleep(5)'],{stdio:[fd,'pipe','pipe'],timeout:100});});throw Error('deadline did not reject');}
 catch(error){expect((error as NodeJS.ErrnoException).code).toBe('ETIMEDOUT');}
 expect(()=>fstatSync(timed)).toThrow();
});
