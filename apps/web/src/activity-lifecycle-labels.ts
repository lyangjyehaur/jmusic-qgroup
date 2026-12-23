import type { z } from 'zod';
import type { ActivityLifecycleAction } from '@qgroup/contracts';
import { uiText } from './language';

export const activityLifecycleLabels:Record<z.infer<typeof ActivityLifecycleAction>,string>={pause:uiText('暫停報名'),resume:uiText('恢復報名'),formation:uiText('確認成團'),start:uiText('標記實際開始'),finish:uiText('標記實際結束'),cancel:uiText('取消活動'),archive:uiText('歸檔活動'),unarchive:uiText('取消歸檔'),remove:uiText('移除活動')};
