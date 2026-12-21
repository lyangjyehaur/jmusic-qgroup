import './beta-avatar.css';
import { useState, type CSSProperties } from 'react';

export function Avatar({name,url,size}:{name:string;url?:string;size:number}) {
  const [failed,setFailed]=useState('');
  const style={'--d':size+'px','--t':((name.codePointAt(0)??0)*109+28)%360} as CSSProperties;
  return <span className="avatar" aria-hidden="true" style={style}>{Array.from(name)[0]}
    {url && failed!==url && <img src={url} alt="" decoding="async" loading="lazy" referrerPolicy="no-referrer" onError={()=>setFailed(url)}/>}
  </span>;
}
