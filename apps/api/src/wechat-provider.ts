import { lstatSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import { DomainError } from '@qgroup/domain';

export const WechatIdentity = z.object({ subject: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/) }).strict();
export interface WechatProvider { clientId: string; exchange(code: string): Promise<z.infer<typeof WechatIdentity>>; checkText?(openid:string,content:string,scene:1|3|4):Promise<{suggest:'pass'|'risky'|'review';traceId:string}> }
/** Only OpenID is returned. AppSecret and session_key never enter application state. */
export function wechatProvider(environment: NodeJS.ProcessEnv = process.env, fetcher: typeof fetch = fetch): WechatProvider | undefined {
  const clientId = environment.REBUILD_WECHAT_APP_ID?.trim();
  let secret = environment.REBUILD_WECHAT_APP_SECRET?.trim();
  const path = environment.REBUILD_WECHAT_APP_SECRET_FILE;
  if (path) {
    try {
      const info = lstatSync(path);
      if (secret || !info.isFile() || info.isSymbolicLink() || (info.mode & 0o077) || info.size > 256) throw Error();
      secret = readFileSync(path, 'utf8').trim();
    } catch { throw Error('Invalid private WeChat credential file'); }
  }
  if (!clientId && !secret) return undefined;
  if (!clientId || !/^wx[a-f0-9]{16}$/.test(clientId) || !secret || !/^[a-fA-F0-9]{32}$/.test(secret)) throw Error('Invalid WeChat configuration');
  let credential:{value:string;until:number}|undefined,credentialJob:Promise<string>|undefined;
  async function json(url:string,body:object){
    const response=await fetcher(url,{method:'POST',body:JSON.stringify(body),headers:{'content-type':'application/json',Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(8000)});
    if(!response.ok||!response.body)throw Error('WeChat safety response unavailable');
    const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;
    try{while(true){const next=await reader.read();if(next.done)break;size+=next.value.byteLength;if(size>65536)throw Error('WeChat safety response too large');chunks.push(next.value);}}finally{await reader.cancel();}
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string,unknown>;
  }
  async function accessToken():Promise<string>{
    if(credential&&credential.until>Date.now())return credential.value;
    if(credentialJob)return credentialJob;
    const job=json('https://api.weixin.qq.com/cgi-bin/stable_token',{grant_type:'client_credential',appid:clientId,secret,force_refresh:false}).then(raw=>{
      const parsed=z.object({access_token:z.string().min(1).max(2048),expires_in:z.number().int().min(1).max(7200)}).parse(raw);
      credential={value:parsed.access_token,until:Date.now()+Math.max(0,parsed.expires_in-60)*1000};return parsed.access_token;
    });
    credentialJob=job;try{return await job;}finally{if(credentialJob===job)credentialJob=undefined;}
  }
  return { clientId, async checkText(openid,content,scene){
    try{
      WechatIdentity.parse({subject:openid});if(!content||Array.from(content).length>2500||![1,3,4].includes(scene))throw Error();
      let raw:Record<string,unknown>={};
      for(let attempt=0;attempt<2;attempt++){
        const token=await accessToken();raw=await json('https://api.weixin.qq.com/wxa/msg_sec_check?'+new URLSearchParams({access_token:token}),{openid,content,scene,version:2});
        if(attempt===0&&[40001,40014,42001].includes(Number(raw.errcode))){credential=undefined;continue;}break;
      }
      const parsed=z.object({errcode:z.literal(0),result:z.object({suggest:z.enum(['pass','risky','review'])}),trace_id:z.string().min(1).max(256)}).parse(raw);
      return {suggest:parsed.result.suggest,traceId:parsed.trace_id};
    }catch{throw new DomainError('CONTENT_CHECK_UNAVAILABLE','內容安全檢查暫時無法完成，請稍後重試',503);}
  }, async exchange(code) {
    try {
      if (!/^[A-Za-z0-9_-]{1,512}$/.test(code)) throw Error();
      const response = await fetcher('https://api.weixin.qq.com/sns/jscode2session?' + new URLSearchParams({ appid: clientId, secret, js_code: code, grant_type: 'authorization_code' }), { redirect: 'error', signal: AbortSignal.timeout(8000), headers: { Accept: 'application/json' } });
      if (!response.ok || !response.body) throw Error();
      const reader = response.body.getReader(), chunks: Uint8Array[] = []; let size = 0;
      try { while (true) { const next = await reader.read(); if (next.done) break; size += next.value.byteLength; if (size > 16384) throw Error(); chunks.push(next.value); } } finally { await reader.cancel(); }
      const value = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
      if (!value || (value.errcode !== undefined && value.errcode !== 0) || typeof value.session_key !== 'string' || !value.session_key) throw Error();
      return WechatIdentity.parse({ subject: value.openid });
    } catch { throw new DomainError('WECHAT_UNAVAILABLE', '微信登入暫時無法完成，請重新取得登入碼後再試', 502); }
  } };
}
