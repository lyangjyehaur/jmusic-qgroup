export function betaDiscoveryReturn(value:unknown,fallback:string) {
  if(typeof value!=='string'||/[\\\u0000-\u0020]/.test(value))return fallback;
  if(!/^\/beta\/(?:interests\/(?:music|anime)(?:\/[^/?#]+)?|people(?:\/[^/?#]+)?|me\/(?:anime|music\/(?:details|contact|share)))(?:\?[^#]*)?(?:#.*)?$/.test(value))return fallback;
  const url=new URL(value,'https://local.invalid');
  return url.pathname+url.search+url.hash===value?value:fallback;
}
