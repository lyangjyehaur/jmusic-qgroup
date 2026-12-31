import type { ReactNode } from 'react';
import type { Viewer } from '@qgroup/contracts';
import { useActivityMode } from './beta-management-mode';
import { BetaButton } from './beta-ui';
import { LoadingNotice } from './shared';

// Keep direct links usable, including when the account menu is behind a dialog.
export function ManagementEntry({viewer,id,children}:{viewer:Viewer;id:string;children:ReactNode}) {
  const {participant,checking,enable}=useActivityMode(viewer,id);
  if(checking)return <LoadingNotice>正在核對發起人…</LoadingNotice>;
  if(participant)return <BetaButton onClick={()=>enable(true)}>開啟管理模式</BetaButton>;
  return <>{children}</>;
}
