import { useOperationMessage, type OperationMessageSetter } from './operation-message';
import { uiText } from './language';
import { Copy } from 'lucide-react';
import { Button } from './kimi-ui';
export function CopyMusicValue({ value, label, compact=false, onMessage }: { value: string; label: string; compact?: boolean; onMessage?:OperationMessageSetter }) {
  const copyLabel = '複製'+(label==='QQ'?' ':'')+label;
  const [, setMessage] = useOperationMessage();
  async function copy() {
    const report=onMessage??setMessage;
    try { await navigator.clipboard.writeText(value); report(uiText("已複製") + label + '。', 'success'); }
    catch { report(uiText("無法自動複製，請選取") + label + uiText("手動複製。"), 'error'); }
  }
  return <div className="music-copy"><Button variant={compact?"ghost":"secondary"} size={compact?"sm":"md"} aria-label={copyLabel} title={copyLabel} onClick={() => void copy()}>{compact?<Copy size={14}/>:<>{copyLabel}</>}</Button>
    </div>;
}
