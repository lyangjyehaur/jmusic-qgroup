import {MySongs} from './personal'
export interface SongInput {title:string;artist:string;version:string;sourceId:string|null;durationMs:number|null}
export interface SongSearch {available:boolean;songs:SongInput[];message:string}
export interface ImportPreview {platform:string;name:string;total:number|null;returned:number;complete:boolean;skipped:number;warnings:string[];songs:SongInput[]}
export interface ImportDraft {url:string;preview:ImportPreview|null;selected:number[];revision:number;levelIndex:number}
export const songLevels=['会唱','部分会唱']
export const singingLevels=['unknown','yes','partial','no']
export const singingLabels=['未标记','会唱','部分会唱','不会']
const hosts=['music.163.com','y.music.163.com','163cn.tv','163cn.com','y.qq.com','c.y.qq.com','i.y.qq.com','url.cn','u.y.qq.com','open.spotify.com','spotify.link','music.apple.com','geo.music.apple.com']
export function playlistURL(input:string){
 const value=input.trim(),match=/^https:\/\/([^/?#]+)(?:[/?#].*)?$/.exec(value)
 if(!match||value.length>2048||/[\u0000-\u0020\u007f]/.test(value)||hosts.indexOf(match[1].toLowerCase())<0)throw Error('请填写网易云、QQ 音乐、Spotify 或 Apple Music 的 HTTPS 公开歌单链接')
 return value
}
export function songFields(value:SongInput):SongInput {
 const title=value.title.trim(),artist=(value.artist||'').trim(),version=(value.version||'').trim()
 if(!title||title.length>160||artist.length>160||version.length>100||/[\u0000-\u001f\u007f]/.test(title+artist+version))throw Error('歌曲资料有误，请重新读取')
 const sourceId=value.sourceId??null,durationMs=value.durationMs??null
 if(sourceId!==null&&!/^[0-9]{1,20}$/.test(sourceId)||durationMs!==null&&(!Number.isInteger(durationMs)||durationMs<0||durationMs>86400000))throw Error('歌曲来源资料有误，请重新读取')
 return{title,artist,version,sourceId,durationMs}
}
export function songKey(song:{title:string;artist:string;version:string}){return JSON.stringify([song.title,song.artist,song.version].map(v=>v.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim()))}
export function importRows(preview:ImportPreview|null,existing:MySongs['songs'],selected:number[]){
 const seen=new Set(existing.map(songKey)),picked=new Set(selected)
 return(preview?.songs||[]).map((song,index)=>{const key=songKey(song),duplicate=seen.has(key);seen.add(key);return{...song,index,duplicate,selected:!duplicate&&picked.has(index)}})
}
export function importCommand(library:MySongs,draft:ImportDraft){
 if(!draft.preview)throw Error('请先解析公开歌单')
 if(draft.revision!==library.revision)throw Error('歌单已有更新，请先核对当前版本并保留选取')
 const songs=importRows(draft.preview,library.songs,draft.selected).filter(row=>row.selected).map(songFields)
 if(!songs.length)throw Error('请选取至少一首未重复的歌曲')
 if(songs.length>500||songs.length>Math.max(0,library.limit-library.songs.length))throw Error('选取数量超过歌单剩余容量，请减少选取')
 if(draft.levelIndex!==0&&draft.levelIndex!==1)throw Error('请选择会唱程度')
 return{command:'import',revision:draft.revision,songs,level:draft.levelIndex===0?'yes':'partial'}
}
