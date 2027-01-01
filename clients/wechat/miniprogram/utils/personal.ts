export interface Selection {entryId:string;level:number}
export interface MusicProfile {id:string;revision:number;selections:Selection[]}
export interface Preference {entryId:string;status:string;liking:number;progress:number|null;revision:number}
export interface AnimeSkill {songId:string;level:string;revision:number}
export interface MyAnime {shared:boolean;revision:number;preferences:Preference[];skills:AnimeSkill[]}
export interface PersonalSong {id:string;title:string;artist:string;version:string;sourceId:string|null;durationMs:number|null;level:string}
export interface MySongs {revision:number;limit:number;songs:PersonalSong[]}
export const statusValues=['unknown','planned','watching','completed','paused','dropped']
export const statusLabels=['未标记','想看','在看','看过','搁置','弃看']
export const levelLabels=['喜欢','熟悉','很熟悉','最喜欢']
export const likingLabels=['未标记','一般','喜欢','非常喜欢']
export function musicCommand(profile:MusicProfile|null,epoch:number,selections:Selection[]){
 if(!Number.isInteger(epoch)||epoch<0)throw Error('请重新读取账号的成分状态')
 if(!selections.length||selections.length>20)throw Error('请选择 1 至 20 个成分词条')
 if(new Set(selections.map(s=>s.entryId)).size!==selections.length)throw Error('成分词条不能重复')
 if(selections.some(s=>!s.entryId||!Number.isInteger(s.level)||s.level<1||s.level>4))throw Error('请选择有效的熟悉程度')
 return {profileId:profile?.id||null,musicEpoch:epoch,revision:profile?.revision||0,selections:selections.map(s=>({...s}))}
}
export function watchCommand(preference:Preference|undefined,entryId:string,statusIndex:number,liking:number,progress:string,episodes:number|null){
 if(!entryId||!statusValues[statusIndex]||!Number.isInteger(liking)||liking<0||liking>3)throw Error('请选择番剧、观看状态和喜欢程度')
 const value=progress.trim()===''?null:Number(progress)
 if(value!==null&&(!/^\d+$/.test(progress.trim())||!Number.isInteger(value)||value<0||value>10000))throw Error('观看进度须为 0 至 10000 的整数')
 if(value!==null&&episodes!==null&&value>episodes)throw Error('观看进度不能超过作品集数')
 return {command:'watch',entryId,status:statusValues[statusIndex],liking,progress:value,revision:preference?.revision||0}
}
export function songCommand(library:MySongs,id:string,fields:{title:string;artist:string;version:string;levelIndex:number},remove=false){
 const existing=library.songs.find(s=>s.id===id)
 if(id&&!existing)throw Error('这首歌已不在当前歌单中，请重新核对')
 if(remove){if(!id)throw Error('请先选择歌曲');return {command:'remove',revision:library.revision,songId:id}}
 const title=fields.title.trim(),artist=fields.artist.trim(),version=fields.version.trim()
 if(!title||title.length>160||artist.length>160||version.length>100||/[\u0000-\u001f\u007f]/.test(title+artist+version))throw Error('请填写有效歌名、歌手和版本')
 if(fields.levelIndex!==0&&fields.levelIndex!==1)throw Error('请选择会唱程度')
 if(!id&&library.songs.length>=library.limit)throw Error('歌单已达上限，请先移除不需要的歌曲')
 return {command:id?'edit':'add',revision:library.revision,...(id?{songId:id}:{}),song:{title,artist,version,sourceId:existing?.sourceId??null,durationMs:existing?.durationMs??null},level:fields.levelIndex===0?'yes':'partial'}
}
