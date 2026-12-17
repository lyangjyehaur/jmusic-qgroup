import {parseGroupPagePath} from '@qgroup/domain/group-navigation';
/** Both supported recovery entries retain their original group through OAuth
 * completion, cancellation and uncertain login results. */
export function isMusicRecoveryReturn(value:string){
 const path=value.split(/[?#]/)[0]!;
 return path==='/me/music/recover'||parseGroupPagePath(path)?.path==='/me/music/recover';
}
