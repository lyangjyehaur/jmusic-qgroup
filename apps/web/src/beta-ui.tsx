import { Button } from '@base-ui/react/button';
import { Input } from '@base-ui/react/input';
import { Toggle } from '@base-ui/react/toggle';
import { ToggleGroup } from '@base-ui/react/toggle-group';
import type { ComponentProps, CSSProperties, Ref } from 'react';

const variants = { primary:'btn', secondary:'btn secondary', quiet:'quiet', icon:'quiet circle', plain:'' };

type ActionProps = Omit<ComponentProps<typeof Button>, 'className'> & {
  variant?: keyof typeof variants;
  className?: string;
};

export function BetaButton({variant='primary', className, ...props}:ActionProps) {
  return <Button type="button" className={[variants[variant], className].filter(Boolean).join(' ')} {...props}/>;
}

export { Input as BetaInput };

export function BetaTextarea({rows,textareaRef, ...props}:Omit<Input.Props,'type'|'render'> & {rows?:number;textareaRef?:Ref<HTMLTextAreaElement>}) {
  return <Input render={<textarea rows={rows} ref={textareaRef}/>} {...props}/>;
}

// A range is always selected. Clicking the active toggle must not clear the filter.
export function BetaSegments({label,options,index,onSelect}:{
  label:string; options:readonly string[]; index:number; onSelect:(index:number)=>void;
}) {
  return <ToggleGroup className="segments" aria-label={label} value={[String(index)]}
    onValueChange={([value])=>{ if(value!==undefined)onSelect(Number(value)); }}
    style={{'--segments':options.length} as CSSProperties}>
    <div aria-hidden="true" className="switch" style={{transform:'translateX('+index*100+'%)'}}/>
    {options.map((text,i)=><Toggle key={i} value={String(i)}>{text}</Toggle>)}
  </ToggleGroup>;
}
