// The texture decoder that three.js ships builds its call wrappers from text, which the lobby's content policy forbids.
// This hands out the same decoder with wrappers made from plain functions, the way Emscripten builds them with DYNAMIC_EXECUTION=0.
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const folder = resolve(fileURLToPath(new URL('../node_modules/three/examples/jsm/libs/basis', import.meta.url)))
export const basisFiles = ['basis_transcoder.js', 'basis_transcoder.wasm']

const invoker = `function craftInvokerFunction(humanName,argTypes,classType,cppInvokerFunc,cppTargetFunc,isAsync){
var argCount=argTypes.length;if(argCount<2){throwBindingError("argTypes array size mismatch! Must at least get return value and 'this' types!")}
var own=argTypes[1]!==null&&classType!==null,stacked=usesDestructorStack(argTypes),returns=argTypes[0].name!=="void",first=own?1:2;
return createNamedFunction(humanName,function(...args){
if(args.length!==argCount-2){throwBindingError("function "+humanName+" called with "+args.length+" arguments, expected "+(argCount-2))}
var destructors=stacked?[]:null,wired=own?[argTypes[1]["toWireType"](destructors,this)]:[];
for(var i=2;i<argCount;++i){wired.push(argTypes[i]["toWireType"](destructors,args[i-2]))}
var rv=cppInvokerFunc(cppTargetFunc,...wired);
if(stacked){runDestructors(destructors)}else{for(var i=first;i<argCount;++i){if(argTypes[i].destructorFunction!==null){argTypes[i].destructorFunction(wired[i-first])}}}
if(returns){return argTypes[0]["fromWireType"](rv)}})}`

const caller = `var __emval_get_method_caller=(argCount,argTypes,kind)=>{var types=emval_lookupTypes(argCount,argTypes);var retType=types.shift();
return emval_addMethodCaller(createNamedFunction("methodCaller<("+types.map(t=>t.name).join(", ")+") => "+retType.name+">",function(obj,func,destructorsRef,args){
var values=[],offset=0;for(var type of types){values.push(type.readValueFromPointer(args+offset));offset+=type["argPackAdvance"]}
var rv=kind===1?new func(...values):kind===0?func.call(obj,...values):func.call(...values);
if(!retType.isVoid){return emval_returnValue(retType,destructorsRef,rv)}}))};`

function swap(text, from, to, made) {
  const start = text.indexOf(from), end = text.indexOf(to, start)
  if (start < 0 || end < 0 || text.indexOf(from, start + 1) >= 0) throw new Error(`The texture decoder changed: "${from}" is not where tools/basis.mjs expects it.`)
  return text.slice(0, start) + made + text.slice(end)
}

export async function readBasis(name) {
  const file = await readFile(join(folder, name))
  if (name !== 'basis_transcoder.js') return file
  let text = file.toString('utf8')
  text = swap(text, 'function newFunc(', 'var __embind_register_class_constructor=', invoker)
  text = swap(text, 'var __emval_get_method_caller=', 'var __emval_get_module_property=', caller)
  if (/newFunc|new Function|\beval\(/.test(text)) throw new Error('The texture decoder still builds code from text.')
  return Buffer.from(text)
}
