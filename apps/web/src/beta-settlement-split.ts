import { parseAmount, parseWeight, splitCents } from '@qgroup/domain';
import type { SettlementEditorInput } from './settlement-editor-record';

type Person = Pick<SettlementEditorInput['people'][number], 'id'|'share'>;
type Item = Pick<SettlementEditorInput['items'][number], 'amount'|'kind'|'scope'|'mode'>;

// Estimate only common charges where we have the exact weights. Use the same
// cent rounding and frozen roster order as the server, separately per item.
export function commonSplit(people: readonly Person[], items: readonly Item[]) {
  if (!people.length || !items.length || items.some(i=>i.scope!=='common'||!['shares','equal'].includes(i.mode))) return null;
  const cents=people.map(()=>0n);
  let total=0n;
  try {
    for (const item of items) {
      const amount=parseAmount(item.amount)*(item.kind==='expense'?1n:-1n);
      const portions=splitCents(amount,people.map(p=>item.mode==='shares'?parseWeight(p.share):1000n));
      total+=amount;
      portions.forEach((part,i)=>{cents[i]=cents[i]!+part;});
    }
  } catch {
    // Partially entered decimals have no useful estimate.
    return null;
  }
  if(cents.some(c=>c<0n))return null;
  const amounts=cents.map(Number);
  return {total:Number(total),min:Math.min(...amounts),max:Math.max(...amounts),
    byId:new Map(people.map((p,i)=>[p.id,amounts[i]!]))};
}
