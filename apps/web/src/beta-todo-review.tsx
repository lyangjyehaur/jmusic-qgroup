import { useRef, useState, type MouseEvent } from 'react';
import { ReviewState } from './beta-review-state';
import { BetaButton } from './beta-ui';
import { lazyPage } from './lazy-page';
import { BetaDialog } from './beta-dialog';
import type { Member } from './member-access';
import type { InboxTodo } from './inbox-todo';

const Review=lazyPage(()=>import('./beta-todo-form'),{workspaceStyles:false});

export function useTodoReview(viewer:Member){
  const [item,setItem]=useState<InboxTodo>();
  const [state,setState]=useState<'ready'|'saving'|'unsafe'>('ready');
  const [warning,setWarning]=useState(false);
  const trigger=useRef<HTMLElement|null>(null);
  function open(event:MouseEvent<HTMLAnchorElement>,todo:InboxTodo){
    if(event.defaultPrevented||event.button!==0||event.metaKey||event.altKey||event.ctrlKey||event.shiftKey||
      !['conditions','withdrawal'].includes(todo.kind))return;
    event.preventDefault();
    trigger.current=event.currentTarget;
    setItem(todo);
  }
  const close=()=>{setWarning(false);setItem(undefined);};
  const dialog=item&&<BetaDialog title={item.kind==='conditions'?'確認活動安排':'處理退出申請'} className="beta-roster-sheet"
    closeLabel="關閉待辦" locked={state==='saving'} returnFocus={trigger} onClose={()=>state==='unsafe'?setWarning(true):close()}>
    <ReviewState.Provider value={setState}><Review viewer={viewer} item={item} close={close}/></ReviewState.Provider>
    {warning&&state==='unsafe'&&<BetaDialog title="草稿未能儲存" closeLabel="取消關閉" onClose={()=>setWarning(false)}>
      <p>關閉後會失去尚未儲存的修改。</p>
      <BetaButton onClick={()=>setWarning(false)}>繼續編輯</BetaButton>
      <BetaButton variant="quiet" onClick={close}>仍要關閉</BetaButton>
    </BetaDialog>}
  </BetaDialog>;
  return {open,dialog};
}
