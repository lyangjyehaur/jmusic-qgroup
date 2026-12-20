type Node={type:string;[key:string]:unknown};
const node=(value:unknown):Node|undefined=>value!==null&&typeof value==='object'&&'type' in value&&typeof value.type==='string'?value as Node:undefined;
const identifier=(value:unknown,name:string)=>node(value)?.type==='Identifier'&&node(value)?.name===name;
function member(value:unknown,object:string,property:string){const n=node(value);return n?.type==='MemberExpression'&&n.computed===false&&identifier(n.object,object)&&identifier(n.property,property);}
function unwrap(value:unknown):Node|undefined{let n=node(value);while(n&&['TSAsExpression','TSSatisfiesExpression','ParenthesizedExpression'].includes(n.type))n=node(n.expression);return n;}
function walk(value:unknown,visit:(n:Node)=>void){
 if(Array.isArray(value)){for(const item of value)walk(item,visit);return;}
 const n=node(value);if(!n)return;visit(n);for(const [key,item] of Object.entries(n))if(!['loc','start','end','extra'].includes(key))walk(item,visit);
}

/** Recognize only preservation of wire params plus the immutable original group.
 * Handler path validators remain in the ordinary route graph. */
export function originalHttpPathInjectionNodes(ast:unknown,file:string):Set<unknown>{
 const allowed=new Set<unknown>();if(file!=='group-original-http.ts')return allowed;
 const program=node(node(ast)?.program),body=program?.body as unknown[]|undefined;if(!body)return allowed;
 const imported=(module:string,name:string)=>body.some(value=>{
  const n=node(value);return n?.type==='ImportDeclaration'&&node(n.source)?.value===module&&(n.specifiers as unknown[]).some(value=>{const s=node(value);return s?.type==='ImportSpecifier'&&identifier(s.imported,name)&&identifier(s.local,name);});
 });
 if(!imported('./group-original-source','originalGroupSource')||!imported('./group-original-request','bindOriginalGroupRequest'))return allowed;
 let sourceBindings=0;walk(ast,n=>{if(n.type==='VariableDeclarator'&&identifier(n.id,'source'))sourceBindings++;});if(sourceBindings!==1)return allowed;
 const exported=body.map(node).find(n=>n?.type==='ExportNamedDeclaration'&&identifier(node(n.declaration)?.id,'registerOriginalGroupHttp'));
 const declaration=node(exported?.declaration),statements=node(declaration?.body)?.body as unknown[]|undefined;
 if(!statements||declaration?.type!=='FunctionDeclaration')return allowed;
 const source=node((node(statements[0])?.declarations as unknown[]|undefined)?.[0]),init=node(source?.init),guard=node(statements[1]),test=node(guard?.test);
 if(!identifier(source?.id,'source')||init?.type!=='CallExpression'||!identifier(init.callee,'originalGroupSource')||(init.arguments as unknown[]).length!==1||!identifier((init.arguments as unknown[])[0],'db'))return allowed;
 if(guard?.type!=='IfStatement'||test?.type!=='UnaryExpression'||test.operator!=='!'||!identifier(test.argument,'source')||node(guard.consequent)?.type!=='ReturnStatement'||node(guard.consequent)?.argument!==null)return allowed;
 walk(declaration,n=>{
  if(n.type!=='ArrowFunctionExpression'||n.async!==true||(n.params as unknown[]).length!==1||!identifier((n.params as unknown[])[0],'request'))return;
  const statements=node(n.body)?.body as unknown[]|undefined;if(statements?.length!==2)return;
  const firstStatement=node(statements[0]),assignment=node(node(statements[1])?.expression);
  let first=node(firstStatement?.expression);
  if(firstStatement?.type==='IfStatement'){
   const test=node(firstStatement.test),check=node(test?.argument);
   if(!imported('./group-original-request','isOriginalGroupRequest')||test?.type!=='UnaryExpression'||test.operator!=='!'||check?.type!=='CallExpression'||!identifier(check.callee,'isOriginalGroupRequest')||firstStatement.alternate!==null)return;
   const args=check.arguments as unknown[];
   if(args.length!==3||!identifier(args[0],'db')||!identifier(args[1],'request')||!member(args[2],'source','groupId'))return;
   first=node(node(firstStatement.consequent)?.expression);
  }
  if(first?.type!=='CallExpression'||!identifier(first.callee,'bindOriginalGroupRequest'))return;
  const args=first.arguments as unknown[];if(args.length!==3||!identifier(args[0],'request')||!identifier(args[1],'db')||!member(args[2],'source','groupId'))return;
  if(assignment?.type!=='AssignmentExpression'||assignment.operator!=='='||!member(assignment.left,'request','params'))return;
  const object=node(assignment.right),properties=object?.properties as unknown[]|undefined;if(object?.type!=='ObjectExpression'||properties?.length!==2)return;
  const spread=node(properties[0]),group=node(properties[1]);
  if(spread?.type!=='SpreadElement'||!member(unwrap(spread.argument),'request','params')||group?.type!=='ObjectProperty'||group.computed!==false||!identifier(group.key,'groupId')||!member(group.value,'source','groupId'))return;
  allowed.add(assignment.left);allowed.add(unwrap(spread.argument));
 });
 return allowed;
}
