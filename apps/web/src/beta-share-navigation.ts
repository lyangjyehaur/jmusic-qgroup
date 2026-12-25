/** A sharing page may return only to this activity in the current group. */
export function betaShareReturn(value:unknown,base:string){
  if(typeof value!=='string'||/[\\\u0000-\u0020]/.test(value))return base;
  const url=new URL(value,'https://local.invalid');
  return url.pathname===base&&url.pathname+url.search+url.hash===value?value:base;
}
