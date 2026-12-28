// Fixed local snapshot. No network or execution of data from the catalog.
import { readFileSync, realpathSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
const parts=JSON.parse(readFileSync(new URL('../references/components.json',import.meta.url)))
const keys=new Map()
const canon=s=>s.trim().toUpperCase()
for (const part of parts) {
  for (const key of [part.sku,part.mpn,...part.aliases]) {
    const name=canon(key)
    if(keys.has(name)&&keys.get(name)!==part)throw Error('Ambiguous component alias')
    keys.set(name,part)
  }
}
export function lookup(name,field){
  const part=keys.get(canon(name))
  const missing=status=>({status,value:null,needsConfirmation:true})
  if(!part)return missing('unknown_component')
  if(field===undefined)return structuredClone(part)
  if(!Object.hasOwn(part.facts,field))return {...missing('unknown_field'),sku:part.sku}
  const fact=part.facts[field]
  const sources=fact.observations.map(o=>[o.source,part.sourceLinks[o.source]])
  return structuredClone({...fact,sku:part.sku,field,checked:part.checked,fitVerified:false,sourceLinks:Object.fromEntries(sources)})
}
if(process.argv[1] && pathToFileURL(realpathSync(process.argv[1])).href===import.meta.url){
  const [name,field,...extra]=process.argv.slice(2)
  if(!name||extra.length||(name==='--list'&&field!==undefined)){
    console.error('Use component.mjs --list or component.mjs SKU [field]')
    process.exitCode=1
  }else{
    const out=name==='--list'?parts.map(({sku,maker,mpn,title,use,reviewFields})=>({sku,maker,mpn,title,use,reviewFields})):lookup(name,field)
    console.log(JSON.stringify(out))
    if(out.needsConfirmation)process.exitCode=2
  }
}
