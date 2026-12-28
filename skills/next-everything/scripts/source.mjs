// Offline adapter for the connected Next Everything get_part tool. No keys or HTTP.
import {readFileSync, realpathSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {plan} from './plan.mjs'
import {lookup} from './component.mjs'

const valid=(x,min=1)=>Number.isSafeInteger(x)&&x>=min
const code=x=>typeof x==='string' && /^[^\x00-\x1f\x7f]{1,160}$/.test(x) && x.trim()===x
const exact=(a,b)=>code(a)&&a.toUpperCase()===b.toUpperCase()
const keys=(obj,allowed)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).every(k=>allowed.includes(k))
function check(ok){if(!ok)throw Error('Check plan, exact piece mappings, results and confirmed sale units')}
function linePrice(offer,terms,need,now){
  const {stock,moq,updated,price_for_qty:priced}=offer
  const currencyKeys=Object.keys(offer).filter(k=>/^unit_price_[a-z]{3}$/.test(k))
  const stamp=typeof updated==='string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.test(updated) ? Date.parse(updated) : NaN
  const info={distributor:offer.distributor,sku:offer.sku,stock:valid(stock,0)?stock:null,moq:valid(moq)?moq:null,
    updated:Number.isFinite(stamp)?updated:null}
  const out=status=>({...info,status,subtotal:null})
  if(!Number.isFinite(stamp)||stamp>now||now-stamp>86400000)return out('refresh_required')
  if(!valid(stock,0)||!valid(moq))return out('check_stock_or_minimum')
  if(!terms)return out('confirm_sale_unit')
  // MOQ, stock, price breaks and order increments are expressed in the seller's units.
  const {piecesPerUnit,orderMultiple}=terms
  const units=Math.ceil(Math.max(moq,Math.ceil(need/piecesPerUnit))/orderMultiple)*orderMultiple
  check(valid(units*piecesPerUnit))
  Object.assign(info,{piecesPerUnit,orderMultiple,units,extraPieces:units*piecesPerUnit-need})
  if(stock<units)return out('insufficient_stock')
  if(currencyKeys.length!==1||!valid(priced))return out('check_price')
  const currency=currencyKeys[0].slice(-3).toUpperCase()
  let price=offer[currencyKeys[0]]
  if(units!==priced){
    // Only the USD ladder has an explicit currency in the get_part contract.
    const tiers=offer.price_breaks
    if(currency!=='USD'||!Array.isArray(tiers)||!tiers.length||
        !tiers.every(t=>valid(t?.qty)&&typeof t.usd==='number'&&t.usd>0)||
        new Set(tiers.map(t=>t.qty)).size!==tiers.length)return out('reprice')
    const at=q=>tiers.filter(t=>t.qty<=q).sort((a,b)=>b.qty-a.qty)[0]?.usd
    if(at(priced)!==price||!at(units))return out('reprice')
    price=at(units)
  }
  if(typeof price!=='number'||price<=0)return out('check_price')
  const micros=Math.round(price*1e6)
  if(!valid(micros*units)||micros/1e6!==price)return out('check_price')
  return {...info,status:'estimate',currency,unitPrice:price,subtotal:micros*units/1e6}
}

export function sourceLines(lines,mapping,results=[],terms=[],when='afterDelivery',now=Date.now()){
  check(['today','afterDelivery'].includes(when)&&Array.isArray(mapping)&&mapping.length<=100&&
    Array.isArray(results)&&results.length<=100&&Array.isArray(terms)&&terms.length<=500)
  const mapped=new Map(),used=new Set(),sales=new Map()
  for(const entry of mapping){
    check(keys(entry,['sku','catalogSku'])&&code(entry.sku)&&code(entry.catalogSku))
    const {sku,catalogSku}=entry
    const part=lookup(catalogSku)
    check(lines.some(l=>l.sku===sku&&l.kind==='part')&&!mapped.has(sku)&&!used.has(catalogSku)&&
      part.sku===catalogSku&&part.stockUnit==='piece')
    mapped.set(sku,part)
    used.add(catalogSku)
  }
  const saleKey=(sku,o)=>JSON.stringify([sku,o.distributor,o.sku])
  for(const t of terms){
    check(keys(t,['catalogSku','distributor','sku','piecesPerUnit','orderMultiple'])&&used.has(t.catalogSku)&&
      code(t.distributor)&&code(t.sku)&&valid(t.piecesPerUnit)&&valid(t.orderMultiple))
    const k=saleKey(t.catalogSku,t)
    check(!sales.has(k))
    sales.set(k,t)
  }
  const requests=[]
  const items=lines.map(l=>{
    if(l.kind!=='part')return {sku:l.sku,status:l.kind==='tool'?'tool':'unknown_stock'}
    const need=when==='today'?l.missing:l.purchaseNeeded
    if(need==null)return {sku:l.sku,status:'unknown_stock'}
    check(valid(need,0))
    const base={sku:l.sku,need}
    if(!need)return {...base,status:'covered'}
    const part=mapped.get(l.sku)
    if(!part)return {...base,status:'unmapped'}
    const match=results.filter(r=>exact(r?.mpn,part.mpn)&&exact(r?.manufacturer,part.maker))
    const detail={...base,catalogSku:part.sku,reviewFields:part.reviewFields,fitVerified:false}
    if(!match.length){
      requests.push({tool:'get_part',arguments:{part:part.mpn,manufacturer:part.maker,qty:need}})
      return {...detail,status:results.length?'no_exact_result':'lookup_required'}
    }
    const rec=match[0]
    if(match.length!==1||rec.error||rec.ambiguous||!Array.isArray(rec.offers))return {...detail,status:'check_result'}
    const seen=new Set()
    const offers=rec.offers.map(o=>{
      check(code(o?.distributor)&&code(o.sku))
      const k=saleKey(part.sku,o)
      check(!seen.has(k))
      seen.add(k)
      return linePrice(o,sales.get(k),need,now)
    })
    return {...detail,status:offers.some(o=>o.status==='estimate')?'estimated':offers.length?'review':'no_offer',
      incompleteSources:Boolean(rec.distributor_notes?.length),offers}
  })
  return {when,requests,items,networkUsed:false,orderAuthorized:false,inventoryChanged:false,
    note:'Only send individual request arguments via an authorized connector. Local estimates exclude shipping, tax and assembly. No offer means unknown cost.'}
}

export function source(input,now=Date.now()){
  check(keys(input,['plan','mapping','when','results','terms']))
  const {items}=plan(input.plan)
  const lines=items.map((r,i)=>({sku:r.sku,kind:input.plan.items[i].shared===undefined?'part':'tool',
    missing:r.missingNow,purchaseNeeded:r.missingAfterDelivery}))
  return sourceLines(lines,input.mapping,input.results,input.terms,input.when,now)
}

if(process.argv[1]&&pathToFileURL(realpathSync(process.argv[1])).href===import.meta.url){
  try{
    const [arg,...rest]=process.argv.slice(2)
    check(arg&&!rest.length)
    const demo=arg==='--demo'
    const input=demo?{plan:{copies:1,items:[{sku:'BIN-1',perBuild:8,onHand:5,reserved:1,incomingFree:2}]},
      mapping:[{sku:'BIN-1',catalogSku:'MG90S'}]}:JSON.parse(readFileSync(arg==='-'?0:arg,'utf8'))
    console.log(JSON.stringify({demo,...source(input)},null,2))
  }catch{
    console.error(JSON.stringify({error:'Use --demo, FILE.json or -. Check input, exact mappings and verified sale units.'}))
    process.exitCode=1
  }
}
