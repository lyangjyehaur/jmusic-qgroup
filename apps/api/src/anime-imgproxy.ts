import { createHmac } from 'node:crypto';
export function localImgproxy(environment:Record<string,string|undefined>,fetcher:typeof fetch=fetch){
 const origin=environment.REBUILD_IMGPROXY_ORIGIN,key=environment.REBUILD_IMGPROXY_KEY,salt=environment.REBUILD_IMGPROXY_SALT;
 if(!origin&&!key&&!salt)return undefined;
 if(!origin||!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)||!key||!salt||!/^[a-f0-9]{64}$/.test(key)||!/^[a-f0-9]{64}$/.test(salt))throw Error('Invalid local imgproxy configuration');
 return async(filename:string)=>{
  if(!/^(?:[a-f0-9]{2}\/|\.preview\/)?[a-f0-9]{64}\.(?:jpg|png|webp)$/.test(filename))throw Error('Invalid local poster');
  const source='local:///'+filename,path='/rs:fit:560:800:0:0/q:80/skp:svg/'+Buffer.from(source).toString('base64url')+'.webp';
  const signature=createHmac('sha256',Buffer.from(key,'hex')).update(Buffer.from(salt,'hex')).update(path).digest('base64url');
  const response=await fetcher(origin+'/'+signature+path,{redirect:'error',signal:AbortSignal.timeout(12000),headers:{Accept:'image/webp'}});
  if(!response.ok||response.headers.get('content-type')?.split(';')[0]!=='image/webp')throw Error('imgproxy unavailable');
  const reader=response.body?.getReader();if(!reader)throw Error('Missing thumbnail');const chunks:Uint8Array[]=[];let size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>1_000_000)throw Error('Thumbnail too large');chunks.push(value);}}finally{await reader.cancel();}
  if(!size)throw Error('Empty thumbnail');return Buffer.concat(chunks);
 };
}
