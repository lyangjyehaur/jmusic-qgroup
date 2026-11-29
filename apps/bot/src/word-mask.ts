import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { botStrip, pythonCasefold } from '@qgroup/domain';
import scripts from '../assets/wordlists/traditional_to_simplified.json';
import bundled from '../assets/sensitive_words.json';
export const ABBREVIATION_REPLACEMENT='[已遮蔽]';
type Span=[number,number];
const letters=/[\p{L}\p{N}]/u;
function normalized(text:string){
  const chars:string[]=[],starts:number[]=[],ends:number[]=[];let position=0;
  for(const char of text){for(const value of pythonCasefold(char.normalize('NFKC'))){const key=(scripts.map as Record<string,string>)[value]??value;if(letters.test(key)){chars.push(key);starts.push(position);ends.push(position+char.length);}}position+=char.length;}
  return {chars,starts,ends};
}
function words(value:unknown){
  if(!Array.isArray(value))throw Error('Sensitive words must be an array');const result=new Set<string>();
  for(const word of value){if(typeof word!=='string'||!botStrip(word))throw Error('Invalid sensitive word');const v=normalized(word).chars.join('');if(!v)throw Error('Invalid sensitive word');result.add(v);}
  return [...result].sort();
}
class Automaton {
  readonly #offsets:Uint32Array;readonly #labels:Uint32Array;readonly #targets:Uint32Array;readonly #fail:Uint32Array;readonly #length:Uint32Array;
  constructor(values:string[]){
    // words() returns sorted, unique strings. Adjacent words share their trie
    // prefix, so construction needs no per-state Map or transition lookup.
    const degrees=[0],lengths=[0],from:number[]=[],labels:number[]=[],targets:number[]=[],path=[0];let previous:string[]=[];
    for(const word of values){
      const chars=Array.from(word);let shared=0;
      while(shared<previous.length&&shared<chars.length&&previous[shared]===chars[shared])shared++;
      path.length=shared+1;
      for(let index=shared;index<chars.length;index++){
        const parent=path.at(-1)!,child=degrees.length;
        from.push(parent);labels.push(chars[index]!.codePointAt(0)!);targets.push(child);degrees[parent]!++;degrees.push(0);lengths.push(0);path.push(child);
      }
      lengths[path.at(-1)!]=chars.length;previous=chars;
    }
    this.#offsets=new Uint32Array(degrees.length+1);
    for(let state=0;state<degrees.length;state++)this.#offsets[state+1]=this.#offsets[state]!+degrees[state]!;
    this.#labels=new Uint32Array(labels.length);this.#targets=new Uint32Array(targets.length);
    const next=this.#offsets.slice();
    for(let edge=0;edge<from.length;edge++){const position=next[from[edge]!]!++;this.#labels[position]=labels[edge]!;this.#targets[position]=targets[edge]!;}
    // JavaScript sorts strings by UTF-16; transitions use Unicode scalars.
    // Sort each adjacency range explicitly, including supplementary letters.
    for(let state=0;state<degrees.length;state++)if(degrees[state]!>1){
      const start=this.#offsets[state]!,end=this.#offsets[state+1]!;
      const ordered=Array.from({length:end-start},(_,index)=>[this.#labels[start+index]!,this.#targets[start+index]!] as const).sort((a,b)=>a[0]-b[0]);
      for(let index=0;index<ordered.length;index++){this.#labels[start+index]=ordered[index]![0];this.#targets[start+index]=ordered[index]![1];}
    }
    this.#fail=new Uint32Array(degrees.length);this.#length=Uint32Array.from(lengths);
    const queue=new Uint32Array(degrees.length);let count=0;
    for(let edge=0;edge<this.#offsets[1]!;edge++)queue[count++]=this.#targets[edge]!;
    for(let index=0;index<count;index++){
      const state=queue[index]!;
      for(let edge=this.#offsets[state]!;edge<this.#offsets[state+1]!;edge++){
        const label=this.#labels[edge]!,child=this.#targets[edge]!;let fallback=this.#fail[state]!,target=this.#next(fallback,label);
        while(fallback&&!target){fallback=this.#fail[fallback]!;target=this.#next(fallback,label);}
        this.#fail[child]=target;this.#length[child]=Math.max(this.#length[child]!,this.#length[target]!);queue[count++]=child;
      }
    }
  }
  get empty(){return this.#offsets[1]===0;}
  #next(state:number,label:number){
    let low=this.#offsets[state]!,high=this.#offsets[state+1]!;
    while(low<high){const mid=(low+high)>>>1,value=this.#labels[mid]!;if(value<label)low=mid+1;else if(value>label)high=mid;else return this.#targets[mid]!;}
    return 0;
  }
  *spans(chars:string[]):Generator<Span>{
    let state=0;
    for(let index=0;index<chars.length;index++){
      const label=chars[index]!.codePointAt(0)!;let target=this.#next(state,label);
      while(state&&!target){state=this.#fail[state]!;target=this.#next(state,label);}state=target;
      const length=this.#length[state]!;if(length)yield [index+1-length,index+1];
    }
  }
}
function replace(text:string,spans:Span[]){const parts:string[]=[];let position=0;for(const [start,end] of spans){parts.push(text.slice(position,start),ABBREVIATION_REPLACEMENT);position=end;}return parts.join('')+text.slice(position);}
/** Compact sparse Aho–Corasick, retaining only the longest suffix per state. */
export class BotWordMask {
  readonly #denied:Automaton;readonly #allowed:Automaton;
  constructor(denied:unknown,allowed:unknown=[]){this.#denied=new Automaton(words(denied));this.#allowed=new Automaton(words(allowed));}
  #spans(text:string):Span[]{
    if(this.#denied.empty)return [];
    const {chars,starts,ends}=normalized(text),allowed=[...this.#allowed.spans(chars)].sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
    const protectedStarts:number[]=[],protectedEnds:number[]=[];let furthest=0;
    for(const [start,end] of allowed){protectedStarts.push(start);furthest=Math.max(furthest,end);protectedEnds.push(furthest);}
    const result:Span[]=[];
    for(const [start,end] of this.#denied.spans(chars)){
      let low=0,high=protectedStarts.length;while(low<high){const mid=(low+high)>>>1;if(protectedStarts[mid]!<=start)low=mid+1;else high=mid;}
      if(low&&protectedEnds[low-1]!>=end)continue;
      let a=starts[start]!;const b=ends[end-1]!;while(result.length&&a<result.at(-1)![1])a=Math.min(a,result.pop()![0]);result.push([a,b]);
    }
    return result;
  }
  mask(text:string){return replace(text,this.#spans(text));}
  maskParts(parts:readonly string[]){
    const spans=this.#spans(parts.join(''));if(!spans.length)return parts.join('');let position=0,index=0;const result:string[]=[];
    for(const part of parts){const end=position+part.length;while(index<spans.length&&spans[index]![1]<=position)index++;const intersects:Span[]=[];for(let i=index;i<spans.length&&spans[i]![0]<end;i++)intersects.push([Math.max(spans[i]![0],position)-position,Math.min(spans[i]![1],end)-position]);
      result.push([...part].some(char=>letters.test(char.normalize('NFKC')))?replace(part,intersects):part);position=end;}
    return result.join('');
  }
}
/** Explicit constructor; importing does not read files or build either automaton. */
export class BotMaskLoader {
  #key='';#mask?:BotWordMask;
  constructor(readonly options:{extraFile?:string;bundledFile?:string}={}){}
  load(){
    const paths=[...(this.options.bundledFile?[resolve(this.options.bundledFile)]:[]),...(this.options.extraFile?[resolve(this.options.extraFile)]:[])];
    const key=paths.map(path=>{const stat=statSync(path,{bigint:true});if(!stat.isFile())throw Error('Invalid word list file');return path+':'+stat.mtimeNs+':'+stat.ctimeNs+':'+stat.size;}).join('\n');
    if(this.#mask&&this.#key===key)return this.#mask;
    const base:unknown=this.options.bundledFile?JSON.parse(readFileSync(this.options.bundledFile,'utf8')):bundled;
    if(!base||typeof base!=='object'||Array.isArray(base)||!Array.isArray((base as {words:unknown}).words))throw Error('Invalid bundled dictionary');
    const {words:denied,allow_words:allowed=[]}=base as {words:unknown[];allow_words?:unknown};
    const extra:unknown=this.options.extraFile?JSON.parse(readFileSync(this.options.extraFile,'utf8')):[];
    if(!Array.isArray(extra))throw Error('Invalid extra word list');
    const mask=new BotWordMask([...denied,...extra],allowed);this.#key=key;this.#mask=mask;return mask;
  }
}
