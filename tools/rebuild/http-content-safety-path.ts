import {parse} from '@babel/parser';

type Node={type:string;[key:string]:unknown};
const node=(value:unknown):Node|undefined=>value!==null&&typeof value==='object'&&'type' in value?value as Node:undefined;
function walk(value:unknown,visit:(n:Node)=>void){
 if(Array.isArray(value)){for(const item of value)walk(item,visit);return;}
 const n=node(value);if(!n)return;visit(n);for(const [key,item] of Object.entries(n))if(!['loc','start','end','extra'].includes(key))walk(item,visit);
}
function semantic(value:unknown):unknown{
 if(Array.isArray(value))return value.map(semantic);
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([key])=>!['loc','start','end','extra','comments','leadingComments','trailingComments','innerComments'].includes(key)).map(([key,item])=>[key,semantic(item)]));
 return value;
}
const expected=parse("const params=request.params as Record<string,string>,rawPath=routePath.replace(/:([A-Za-z0-9_]+)/g,(_match,key:string)=>encodeURIComponent(params[key]??''));",{sourceType:'module',plugins:['typescript']}).program.body[0];
const routeGuard=parse("const routePath=request.routeOptions.url;if(!routePath)return;",{sourceType:'module',allowReturnOutsideFunction:true,plugins:['typescript']}).program.body;
const guardBinding=JSON.stringify(semantic(routeGuard));
const binding=JSON.stringify(semantic((expected as {declarations:unknown[]}).declarations));

/** Only the global safety hook may read the decoded parameter bag to rebuild
 * its canonical route. Business handlers still require their shared validators. */
export function wechatContentPathInjectionNodes(ast:unknown,file:string):Set<unknown>{
 const allowed=new Set<unknown>();if(file!=='wechat-content-safety.ts')return allowed;
 walk(ast,n=>{
  if(n.type!=='FunctionDeclaration'||node(n.id)?.name!=='registerWechatContentSafety')return;
  walk(n,call=>{
   if(call.type!=='CallExpression'||node(call.callee)?.type!=='MemberExpression'||node(node(call.callee)?.object)?.name!=='app'||node(node(call.callee)?.property)?.name!=='addHook')return;
   const args=call.arguments as unknown[];if(node(args[0])?.value!=='preHandler'||args.length!==2)return;
   const hook=node(args[1]);if(hook?.type!=='ArrowFunctionExpression'||hook.async!==true||node((hook.params as unknown[])[0])?.name!=='request')return;
   const statements=node(hook.body)?.body as unknown[]??[];
   for(let index=2;index<statements.length;index++){
    const statement=statements[index];
    if(JSON.stringify(semantic(statements.slice(index-2,index)))!==guardBinding)continue;
    const declarations=node(statement)?.declarations as unknown[]|undefined;
    if(!declarations||declarations.length<2||JSON.stringify(semantic(declarations.slice(0,2)))!==binding)continue;
    allowed.add(node(node(declarations[0])?.init)?.expression);
   }
  });
 });
 return allowed;
}
