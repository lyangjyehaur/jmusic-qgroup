import {useEffect,useId,useRef,useState,type ReactNode} from 'react';
import {Search,X} from 'lucide-react';
import {BetaButton,BetaInput} from './beta-ui';

/** Search opens on demand; URL values remain the source of truth. */
export function DiscoveryTools({q,label,placeholder,change,children,action,leading}:{
  q:string;label:string;placeholder:string;change:(value:string)=>void;children?:ReactNode;action?:ReactNode;leading?:ReactNode;
}){
  const id=useId(),input=useRef<HTMLInputElement>(null),trigger=useRef<HTMLButtonElement>(null);
  const [expanded,setExpanded]=useState(!!q),focus=useRef(false);
  const open=expanded||!!q;
  function show(){focus.current=true;setExpanded(true);input.current?.focus();}
  function close(){change('');setExpanded(false);trigger.current?.focus({preventScroll:true});}
  useEffect(()=>{if(open&&focus.current){input.current?.focus();focus.current=false;}},[open]);
  useEffect(()=>{
    const shortcut=(event:KeyboardEvent)=>{
      if(event.defaultPrevented||event.isComposing||event.altKey||document.querySelector('.beta-app [role=dialog],.beta-app [role=menu],.beta-app [role=listbox]'))return;
      const editing=(event.target as Element|null)?.closest('input,textarea,select,[contenteditable=true],[role=combobox]');
      if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'||event.key==='/'&&!editing&&!event.ctrlKey&&!event.metaKey){event.preventDefault();show();}
    };
    window.addEventListener('keydown',shortcut);return()=>window.removeEventListener('keydown',shortcut);
  });
  return <>
    <div className="discovery-tools discovery-toolbar">
      {leading}
      <BetaButton ref={trigger} variant="icon" aria-label={label} aria-expanded={open} aria-controls={open?id:undefined}
        title={open?'關閉搜尋':label} onClick={()=>open?close():show()}><Search className="icon" aria-hidden/></BetaButton>
      {children}
    </div>
    {open&&<div id={id} className="discovery-search-row">
      <div className="discovery-search"><Search className="icon" aria-hidden/>
        <BetaInput ref={input} type="search" aria-label={label} placeholder={placeholder} value={q}
          onChange={event=>change(event.target.value)} onKeyDown={event=>{
            if(event.key==='Escape'&&!event.nativeEvent.isComposing){event.preventDefault();close();}
          }}/>
        <BetaButton variant="icon" aria-label={q?'清除搜尋':'關閉搜尋'} onClick={()=>{
          if(!q)return close();change('');input.current?.focus();
        }}><X className="icon" aria-hidden/></BetaButton>
      </div>{action}
    </div>}
  </>;
}
