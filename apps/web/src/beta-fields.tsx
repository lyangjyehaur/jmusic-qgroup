import { useContext, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Checkbox } from '@base-ui/react/checkbox';
import { Select } from '@base-ui/react/select';
import { Switch } from '@base-ui/react/switch';
import { NumberField } from '@base-ui/react/number-field';
import { Check, ChevronDown, Minus, Plus } from 'lucide-react';
import { BetaSurface } from './beta-dialog';
import { displayLocale, uiText } from './language';
import './beta-fields.css';

type Setting<T> = { label:string; value:T; disabled:boolean; onChange:(value:T)=>void };

export function BetaCheckbox({label,value,disabled,onChange}: Omit<Setting<boolean>, 'label'> & {label:ReactNode}) {
  const id=useId();
  return <label className="beta-consent" htmlFor={id}>
    <Checkbox.Root id={id} checked={value} disabled={disabled} onCheckedChange={onChange}
      className="beta-checkbox" aria-labelledby={id+'-label'}>
      <Checkbox.Indicator><Check className="icon" aria-hidden="true"/></Checkbox.Indicator>
    </Checkbox.Root>
    <span id={id+'-label'}>{label}</span>
  </label>;
}

export function BetaSelect<T extends string>({label,value,options,disabled,onChange,icon}:Setting<T> & {
  options:readonly (readonly [T,string])[]; icon?:ReactNode;
}) {
  const container=useContext(BetaSurface);
  const [open,setOpen]=useState(false);
  const trigger=useRef<HTMLButtonElement>(null),popup=useRef<HTMLDivElement>(null),restoreFocus=useRef(false);
  useLayoutEffect(()=>{
    if(disabled||open||!restoreFocus.current)return;
    // Wait for Base UI's trigger state and popup focus cleanup to finish. An
    // immediate save may have disabled the button before focus could return.
    const frame=requestAnimationFrame(()=>{
      const active=document.activeElement;
      if(active===document.body||popup.current?.contains(active))trigger.current?.focus({preventScroll:true});
      restoreFocus.current=false;
    });
    return ()=>cancelAnimationFrame(frame);
  },[disabled,open,value]);
  const pendingOpen=useRef(false);
  const cancelPendingOpen=useRef(false);
  // Base UI defers mousedown opening by one animation frame; Escape during that
  // frame or while the list is still mounting must keep the menu closed.
  function escape(e:React.KeyboardEvent){
    if(e.key==='Escape'&&!e.nativeEvent.isComposing&&(open||pendingOpen.current)){
      e.preventDefault();
      if(pendingOpen.current){cancelPendingOpen.current=true;pendingOpen.current=false;}
      if(open)setOpen(false);
    }
  }
  const items=options.map(([value,label])=>({value,label}));
  return <Select.Root<T> items={items} disabled={disabled} value={value} open={open&&!disabled}
    onOpenChange={(next,details)=>{
      pendingOpen.current=false;
      if(next&&cancelPendingOpen.current&&details.event instanceof MouseEvent){
        cancelPendingOpen.current=false;
        details.cancel();
        return;
      }
      cancelPendingOpen.current=false;
      setOpen(next);
    }}
    onValueChange={next=>{if(next!==null){if(next!==value)restoreFocus.current=true;onChange(next);}}}>
    <Select.Trigger ref={trigger} onMouseDown={e=>{if(!open&&!disabled&&e.button===0){pendingOpen.current=true;cancelPendingOpen.current=false;}}}
      onKeyDownCapture={escape} className={'beta-control beta-select'+(icon?' compact':'')} aria-label={label}>
      {icon}<Select.Value>{()=>items.find(item=>item.value===value)?.label??value}</Select.Value>
      <ChevronDown className="icon" aria-hidden="true"/>
    </Select.Trigger>
    <Select.Portal container={container}>
      <Select.Positioner className="beta-positioner" sideOffset={6} align="end"
        alignItemWithTrigger={false} collisionPadding={12}>
        <Select.Popup ref={popup} className="beta-options">
          <Select.List className="beta-options-list" aria-label={label}>
            {items.map(item=><Select.Item key={item.value} value={item.value} className="beta-option">
              <Select.ItemText>{item.label}</Select.ItemText>
              <Select.ItemIndicator><Check className="icon" aria-hidden="true"/></Select.ItemIndicator>
            </Select.Item>)}
          </Select.List>
        </Select.Popup>
      </Select.Positioner>
    </Select.Portal>
  </Select.Root>;
}

export function BetaSwitch({label,value,disabled,onChange}:Setting<boolean>) {
  return <Switch.Root nativeButton render={<button type="button"/>} className="beta-toggle"
    aria-label={label} checked={value} disabled={disabled} onCheckedChange={onChange}>
    <Switch.Thumb className="beta-thumb"/>
  </Switch.Root>;
}

export function BetaCount({label,value,disabled,onChange,max}:Setting<string> & {max:number}) {
  return <NumberField.Root className="beta-number" disabled={disabled} min={0} max={max} step={1} allowOutOfRange
    locale={displayLocale()} format={{useGrouping:false,maximumFractionDigits:0}}
    value={value===''?null:Number(value)} onValueChange={n=>onChange(n===null?'':String(n))}>
    <NumberField.Group>
      <NumberField.Decrement aria-label={uiText('減少')+label}><Minus className="icon"/></NumberField.Decrement>
      <NumberField.Input aria-label={label} aria-roledescription={uiText('數字欄位')} inputMode="numeric"
        onFocus={e=>e.currentTarget.select()}/>
      <NumberField.Increment aria-label={uiText('增加')+label}><Plus className="icon"/></NumberField.Increment>
    </NumberField.Group>
  </NumberField.Root>;
}
