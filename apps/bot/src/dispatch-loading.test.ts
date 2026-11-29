import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Metafile } from 'esbuild';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDatabase } from '@qgroup/database';
import { BotDispatchWorkers } from './dispatch-workers';
import { loadBotConfig } from './config';

let root:string,meta:Metafile,workerURL:URL;
beforeAll(async()=>{
  root=mkdtempSync(resolve('.dispatch-loading-test-'));
  const {buildBotDispatch}=await import(new URL('../../../tools/rebuild/build-bot-dispatch.mjs',import.meta.url).href);
  ({metafile:meta}=await buildBotDispatch({outdir:root,logLevel:'silent'}));
  const wrapper=join(root,'synthetic.mjs');
  writeFileSync(wrapper,"globalThis.fetch=async(url)=>{if(String(url)!=='https://lab.magiconch.com/api/nbnhhsh/guess')throw Error('External network forbidden');return new Response('[{\"name\":\"yyds\",\"trans\":[\"正常释义\",\"傻逼\"]}]');};await import('./dispatch-task.mjs');");
  workerURL=pathToFileURL(wrapper);
});
afterAll(()=>rmSync(root,{recursive:true,force:true}));
describe('production bot dispatch loading',()=>{
  it('keeps the complete dictionary behind a dynamic import in the production builder',()=>{
    const files=Object.values(meta.outputs);
    const abbreviation=files.find(file=>file.entryPoint==='apps/bot/src/dispatch-abbreviations.ts');
    expect(abbreviation).toBeDefined();expect(Object.keys(abbreviation!.inputs)).toContain('apps/bot/assets/sensitive_words.json');
    expect(files.some(file=>file.imports.some(entry=>entry.kind==='dynamic-import'&&!entry.external))).toBe(true);
  });
  it('loads the split production chunks on first lookup and preserves masking/cache/public replies',async()=>{
    const path=join(root,'state.sqlite3'),db=openDatabase(path),sent:string[]=[];
    db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify({enabled:false,dry_run:false,replies_enabled:true,groups:[{id:'group',name:'',replies:true,broadcast:false}]}));
    const workers=new BotDispatchWorkers(loadBotConfig({KANBAN_DB:path,KANBAN_BOT_DRY_RUN:'0'}),{workerURL,api:{replyGroup:async(_group,text)=>{sent.push(text);return {ok:true,code:0,data:{},status:200,kind:'ok',platformTrace:null};}}});
    const signal=new AbortController().signal;
    try{
      await workers.reply({group:'group',command:'帮助',argument:'',msgId:'public'},signal);
      await workers.reply({group:'group',command:'缩写',argument:'yyds',msgId:'first'},signal);
      await workers.reply({group:'group',command:'缩写',argument:'yyds',msgId:'cached'},signal);
      expect(sent).toHaveLength(3);expect(sent[1]).toContain('正常释义、[已遮蔽]');expect(sent[1]).not.toContain('傻逼');expect(sent[2]).toBe(sent[1]);
      expect(db.prepare('SELECT count(*) AS n FROM bot_outbox').get()).toEqual({n:0});
    }finally{await workers.close();db.close();}
  });
});
