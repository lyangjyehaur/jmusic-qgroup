import {useRef} from 'react';
import {Search,X} from 'lucide-react';
import {BetaButton,BetaInput} from './beta-ui';

export const searchKey=(value:string)=>value.normalize('NFKC').toLowerCase().trim();

type Props={
  className:string;label:string;placeholder?:string;value:string;
  change:(text:string)=>void;close?:()=>void;clearLabel?:string;
  type?:'text'|'search';
};

export function ActivitySearch({className,label,placeholder,value,change,close,clearLabel='清除搜尋',type='text'}:Props){
  const input=useRef<HTMLInputElement>(null);
  function reset(){
    if(!value&&close)return close();
    change('');
    input.current?.focus({preventScroll:true});
  }
  return <div className={'beta-inline-search '+className}>
    <Search className="icon" aria-hidden/>
    <BetaInput ref={input} type={type} enterKeyHint="search" autoFocus={!!close} aria-label={label}
      placeholder={placeholder??label} value={value} onChange={event=>change(event.target.value)}
      onKeyDown={event=>{
        if(event.nativeEvent.isComposing||event.nativeEvent.keyCode===229)return;
        // The room and settlement editors share a form. Search must never submit it.
        if(event.key==='Enter'){event.preventDefault();event.currentTarget.blur();}
        if(event.key==='Escape'&&(value||close)){
          event.preventDefault();event.stopPropagation();reset();
        }
      }}/>
    {(value||close)&&<BetaButton variant="icon" aria-label={value?clearLabel:'關閉搜尋'}
      onMouseDown={event=>event.preventDefault()} onClick={reset}><X className="icon" aria-hidden/></BetaButton>}
  </div>;
}
