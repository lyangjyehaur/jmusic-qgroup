import { uiText } from './language';
import { Link } from 'react-router-dom';
import { WarningNotice } from './shared';
export function legacyAuthorizationDestination(input:{method:string;path:string}){
 if(input.method!=='POST')return null;
 if(['/api/auth/qq/start','/api/auth/qq/finish','/api/register'].includes(input.path))return {path:'/login',label:uiText('登入'),message:uiText('請到登入頁查看目前帳號；尚未登入時，重新登入。')};
 if(input.path==='/api/account/accept')return {path:'/me/devices',label:uiText('裝置與帳號紀錄'),message:uiText('請到裝置頁查看授權結果；尚未授權時，重新建立授權連結。')};
 if(['/api/account/link','/api/account/revoke'].includes(input.path))return {path:'/me/devices',label:uiText('裝置與帳號紀錄'),message:uiText('請到裝置頁查看授權結果，再選擇建立或撤銷授權。')};
 if(['/api/account/switch','/api/auth/close','/api/auth/logout'].includes(input.path))return {path:'/me/accounts',label:uiText('帳號'),message:uiText('請到帳號頁查看目前帳號，再選擇切換、登出或關閉。')};
 return null;
}
export function LegacyAuthorizationRecovery({input}:{input:{method:string;path:string}}){const destination=legacyAuthorizationDestination(input);return destination?<WarningNotice>{destination.message}<Link to={destination.path}>前往{destination.label}</Link></WarningNotice>:null;}
