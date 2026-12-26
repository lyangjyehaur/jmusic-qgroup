import { Children, Fragment, cloneElement, isValidElement, useContext, useId, type ComponentProps, type ReactNode } from 'react';
import { Search, X } from 'lucide-react';
import { Checkbox as LegacyCheckbox, Field as LegacyField, SearchInput as LegacySearchInput, Select as LegacySelect } from './kimi-ui';
import { BetaSurface } from './beta-dialog';
import { BetaButton, BetaInput, BetaTextarea } from './beta-ui';
import { BetaCheckbox, BetaSelect } from './beta-fields';
export { Button } from './beta-compatible-button';

// Presentation adapters keep the existing welcome controller and saved records shared.
export function Select({children,value,onChange,disabled,'aria-label':label,...props}:ComponentProps<typeof LegacySelect>) {
  const beta=useContext(BetaSurface);
  if(!beta)return <LegacySelect {...props} value={value} onChange={onChange} disabled={disabled} aria-label={label}>{children}</LegacySelect>;
  function optionsIn(node:ReactNode):React.ReactElement[] {
    return Children.toArray(node).flatMap(child=>!isValidElement(child)?[]:child.type===Fragment?optionsIn((child.props as {children:ReactNode}).children):child.type==='option'?[child]:[]);
  }
  const options=optionsIn(children).map(option=>{
    const item=option.props as {value:string|number;children:ReactNode};
    return [String(item.value),String(item.children)] as const;
  });
  return <BetaSelect label={label??String(props.label??'選項')} value={String(value??'')} options={options} disabled={!!disabled}
    onChange={next=>{if(next!==String(value??''))onChange?.({target:{value:next}});}}/>;
}

export function Field({children,label,...props}:ComponentProps<typeof LegacyField>) {
  const beta=useContext(BetaSurface),id=useId();
  const child=isValidElement<Record<string,unknown>>(children)?children:null;
  if(!beta)return <LegacyField {...props} label={label}>{child?.type===Select?<LegacySelect {...child.props}/>:children}</LegacyField>;
  const described=[child?.props['aria-describedby'],(props.error||props.hint)&&id+'-note'].filter(Boolean).join(' ')||undefined;
  const fieldProps={id,...(props.error?{'aria-invalid':true}:{}),'aria-describedby':described};
  const control=child?.type==='input'?<BetaInput {...child.props} {...fieldProps}/>:child?.type==='textarea'?<BetaTextarea {...child.props} {...fieldProps}/>:child?.type===Select?cloneElement(child,{'aria-label':child.props['aria-label']??String(label)}):child?cloneElement(child):children;
  return <div className="beta-onboarding-field">
    <label htmlFor={child?.type==='input'||child?.type==='textarea'?id:undefined}>{label}</label>{control}
    {(props.error||props.hint)&&<small id={id+'-note'} role={props.error?'alert':undefined}>{props.error||props.hint}</small>}
  </div>;
}

export function Checkbox({label,checked,disabled,onChange,...props}:ComponentProps<typeof LegacyCheckbox>) {
  const beta=useContext(BetaSurface);
  if(!beta)return <LegacyCheckbox {...props} label={label} checked={checked} disabled={disabled} onChange={onChange}/>;
  return <BetaCheckbox label={label} value={!!checked} disabled={!!disabled} onChange={value=>onChange?.({target:{checked:value}} as Parameters<NonNullable<typeof onChange>>[0])}/>;
}

export function SearchInput(props:ComponentProps<typeof LegacySearchInput>) {
  const beta=useContext(BetaSurface);
  if(!beta)return <LegacySearchInput {...props}/>;
  return <div className="beta-onboarding-search">
    <Search className="icon" aria-hidden="true"/>
    <BetaInput type="search" value={props.value} disabled={props.disabled} autoFocus={props.autoFocus}
      aria-label={props.label??props.placeholder} placeholder={props.placeholder} onChange={event=>props.onChange(event.target.value)}
      onKeyDown={event=>{if(event.key==='Escape'&&!event.nativeEvent.isComposing&&props.value){event.preventDefault();props.onChange('');}}}/>
    {props.value&&<BetaButton variant="icon" aria-label="清除搜尋" disabled={props.disabled} onClick={event=>{
      event.currentTarget.parentElement?.querySelector('input')?.focus();props.onChange('');
    }}><X className="icon"/></BetaButton>}
  </div>;
}
