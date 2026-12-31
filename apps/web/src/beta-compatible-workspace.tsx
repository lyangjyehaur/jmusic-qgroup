import { useContext, useEffect, useRef, useState, type ReactNode, type ComponentProps } from 'react';
import { Dialog as LegacyDialog } from 'yahha-ui';
import { Popover } from '@base-ui/react/popover';
import { Tabs as BaseTabs } from '@base-ui/react/tabs';
import { RadioGroup as BaseRadioGroup } from '@base-ui/react/radio-group';
import { Radio } from '@base-ui/react/radio';
import { ChevronDown, Ellipsis, X } from 'lucide-react';
import { PopupMenu as LegacyPopupMenu, RadioGroup as LegacyRadioGroup, Tabs as LegacyTabs } from './kimi-ui';
import { BetaDialog, BetaSurface } from './beta-dialog';
import { BetaButton } from './beta-ui';
import { useLocation } from './router';

// The controllers retain their original contracts and records on both surfaces.
export function Dialog(props:ComponentProps<typeof LegacyDialog> & {locked?:boolean}) {
  const beta=useContext(BetaSurface),lastFocus=useRef<HTMLElement|null>(null),wasOpen=useRef(false);
  useEffect(()=>{if(props.open&&!wasOpen.current)lastFocus.current=document.activeElement as HTMLElement;wasOpen.current=props.open;},[props.open]);
  if(!beta)return <LegacyDialog {...props}/>;
  return props.open?<BetaDialog title={String(props.title)} closeLabel={props.closeLabel??'關閉'} locked={props.locked}
    returnFocus={lastFocus} onClose={()=>props.onOpenChange?.(false)}>{props.children}</BetaDialog>:null;
}

export function Tabs(props:ComponentProps<typeof LegacyTabs>) {
  const beta=useContext(BetaSurface);
  if(!beta)return <LegacyTabs {...props}/>;
  return <BaseTabs.Root value={props.value} onValueChange={value=>{if(typeof value==='string')props.onChange(value);}}>
    <BaseTabs.List className={'beta-workspace-tabs '+(props.listClassName??'')} aria-label={props.label}>
      {props.items.map(item=><BaseTabs.Tab key={item.value} value={item.value}>{item.label}{item.count!==undefined&&<small>{item.count}</small>}</BaseTabs.Tab>)}
    </BaseTabs.List>
    {props.items.map(item=><BaseTabs.Panel key={item.value} value={item.value}>{item.value===props.value?props.children:null}</BaseTabs.Panel>)}
  </BaseTabs.Root>;
}

export function RadioGroup<T extends string>(props:ComponentProps<typeof LegacyRadioGroup<T>>) {
  const beta=useContext(BetaSurface);
  if(!beta)return <LegacyRadioGroup {...props}/>;
  return <BaseRadioGroup value={props.value} disabled={props.disabled} aria-label={String(props.label)}
    className="beta-song-levels" onValueChange={value=>props.onValueChange?.(value as T)}>
    {props.options.map(option=><Radio.Root key={option.value} value={option.value} className="beta-song-level" aria-label={String(option.label)}>{option.label}</Radio.Root>)}
  </BaseRadioGroup>;
}

export function PopupMenu(props:ComponentProps<typeof LegacyPopupMenu>) {
  const beta=useContext(BetaSurface),location=useLocation(),[open,setOpen]=useState(false);
  useEffect(()=>{setOpen(false);},[location.key]);
  if(!beta)return <LegacyPopupMenu {...props}/>;
  return <Popover.Root open={open} onOpenChange={value=>{setOpen(value);props.onOpenChange?.(value);}}>
    <Popover.Trigger render={<BetaButton variant="icon"/>} aria-label={props.label}>{props.title}</Popover.Trigger>
    <Popover.Portal container={beta}><Popover.Positioner align="end" sideOffset={6} collisionPadding={12}>
      <Popover.Popup className="beta-workspace-popover">
        <div className="row"><Popover.Title>{props.heading??props.label}</Popover.Title><Popover.Close className="quiet circle" aria-label="關閉選單"><X className="icon"/></Popover.Close></div>
        {props.children}
      </Popover.Popup>
    </Popover.Positioner></Popover.Portal>
  </Popover.Root>;
}

/** Keep the overflow trigger as the return target when an action opens a dialog. */
export function BetaActions({label,id,children,caption}:{label:string;id?:string;caption?:string;children:ReactNode}) {
  const surface=useContext(BetaSurface),trigger=useRef<HTMLButtonElement>(null);
  const [open,setOpen]=useState(false);
  return <Popover.Root open={open} onOpenChange={setOpen}>
    <Popover.Trigger ref={trigger} render={<BetaButton variant={caption?'quiet':'icon'}/>} id={id} aria-label={label} title={label}>
      {caption?<>{caption}<ChevronDown className="icon" aria-hidden/></>:<Ellipsis className="icon"/>}
    </Popover.Trigger>
    <Popover.Portal container={surface}><Popover.Positioner align="end" sideOffset={4} collisionPadding={12}>
      <Popover.Popup aria-label={label} className="beta-workspace-popover beta-action-list" onClickCapture={e=>{
        if(!(e.target instanceof Element)||!e.target.closest('a,button:not(:disabled)'))return;
        trigger.current?.focus({preventScroll:true});
        setOpen(false);
      }}>{children}</Popover.Popup>
    </Popover.Positioner></Popover.Portal>
  </Popover.Root>;
}
