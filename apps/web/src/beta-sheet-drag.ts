import {useRef,type PointerEvent} from 'react';

// Only the heading owns the gesture. Body scrolling, text selection and the
// close button retain their browser behavior. Use the normal guarded close.
export function useSheetDrag(sheet:HTMLElement|null,locked:boolean){
  const origin=useRef<{id:number;y:number;x:number}|null>(null);
  function clear(){
    origin.current=null;
    sheet?.removeAttribute('data-dragging');
    sheet?.style.removeProperty('--sheet-drag');
  }
  function distance(e:PointerEvent){
    const start=origin.current;
    if(!start||start.id!==e.pointerId)return 0;
    const y=e.clientY-start.y;
    return y>Math.abs(e.clientX-start.x)?y:0;
  }
  return {
    onPointerDown(e:PointerEvent<HTMLDivElement>){
      if(!sheet||locked||!e.isPrimary||e.pointerType!=='touch'||
        !matchMedia('(max-width:730px)').matches||
        sheet.matches('.beta-finance-editor-dialog,.beta-room-editor-dialog,[data-short]')||
        (e.target as Element).closest('button,a,input'))return;
      origin.current={id:e.pointerId,y:e.clientY,x:e.clientX};
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove(e:PointerEvent<HTMLDivElement>){
      if(!sheet||!origin.current||origin.current.id!==e.pointerId)return;
      if(locked){clear();return;}
      const y=distance(e);
      if(!y&&!sheet.hasAttribute('data-dragging'))return;
      sheet.setAttribute('data-dragging','');
      sheet.style.setProperty('--sheet-drag',Math.min(y,150)+'px');
    },
    onPointerUp(e:PointerEvent<HTMLDivElement>){
      const dismiss=!locked&&distance(e)>=78;
      clear();
      if(dismiss)e.currentTarget.querySelector<HTMLButtonElement>('button:not(:disabled)')?.click();
    },
    onLostPointerCapture:clear,
    onPointerCancel:clear,
  };
}
