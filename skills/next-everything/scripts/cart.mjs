// Whole-basket comparison. All arithmetic inside the solver uses integer millionths.
// No network, external dependencies, inventory writes or purchase operations.
import { readFileSync, realpathSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { plan } from './plan.mjs'
import { lookup } from './component.mjs'
import { sourceLines } from './source.mjs'
import { withPreferences } from './preferences.mjs'
import { shippingRules } from './shipping.mjs'

const scale=1_000_000
const flags={networkUsed:false,orderAuthorized:false,inventoryChanged:false}
function check(ok,msg='Check items, confirmed offers and shipping rules'){
  if(!ok)throw new Error(msg)
}
const count=(n,min=1)=>Number.isSafeInteger(n)&&n>=min
const label=s=>typeof s==='string'&&s.trim()===s&&/^[^\x00-\x1f\x7f]{1,160}$/.test(s)
const fields=(x,allowed)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>allowed.includes(k))
function checked(n){check(count(n,0),'Amount or quantity exceeds safe integer range');return n}
function money(n,allowZero=false){
  const u=Math.round(n*scale)
  check(count(u,allowZero?0:1)&&u/scale===n,'Expected a price in major currency units with at most six decimals')
  return u
}
const amount=n=>n/scale
const roundUp=(q,m)=>checked(Math.ceil(q/m)*m)
const key=(...args)=>JSON.stringify(args)
const matches=(actual,expected)=>label(actual)&&actual.toUpperCase()===expected.toUpperCase()
const priceAt=(tiers,qty)=>tiers.findLast(t=>t.qty<=qty)?.price

function normalize(lines,input,now){
  const {currency,shipping=[],listings=[],mapping=[],results=[],terms=[],extraPieces=[]}=input
  check(typeof currency==='string'&&/^[A-Z]{3}$/.test(currency),'Set one three-letter comparison currency')
  check(Array.isArray(shipping)&&shipping.length<=50&&Array.isArray(listings)&&listings.length<=500)
  const shops=new Map(),seen=new Set(),available=new Map(),excluded=[],warnings=[],extras=new Map()
  const bySku=new Map(lines.map(l=>[l.sku,l]))
  check(lines.length>0&&lines.length<=100&&bySku.size===lines.length)
  const vendors=new Set()
  for(const s of shipping){
    check(fields(s,['distributor','fee','freeFrom','minimum','profile','method','confirmed','deliveryMethod','deliveryDays'])&&
      label(s.distributor)&&!vendors.has(s.distributor))
    vendors.add(s.distributor)
    for(const k of ['fee','freeFrom','minimum'])if(s[k]!==undefined)money(s[k],true)
  }
  const {rows,issues}=shippingRules(input,now)
  warnings.push(...issues)
  for(const s of rows){
    const fee=s.fee===null?null:money(s.fee,true),minimum=money(s.minimum??0,true)
    const freeFrom=s.freeFrom===undefined?null:money(s.freeFrom,true)
    const memberFrom=s.memberFrom===undefined?null:money(s.memberFrom,true)
    const favorites=input.shopping?.preferredSellers??[]
    const preferred=favorites.includes(s.distributor)||Boolean(s.rule?.profile&&favorites.includes(s.rule.profile))
    const rule={...s.rule,...(s.deliveryMethod?{deliveryMethod:s.deliveryMethod}:{}),
      ...(s.deliveryDays!==undefined?{deliveryDays:s.deliveryDays}:{}),...(favorites.length?{preferred}:{})}
    shops.set(s.distributor,{fee,minimum,freeFrom,memberFrom,rule,
      cap:Math.max(minimum,freeFrom??0,memberFrom??0)})
  }
  check(Array.isArray(extraPieces)&&extraPieces.length<=100)
  for(const row of extraPieces){
    check(fields(row,['sku','max'])&&bySku.has(row.sku)&&count(row.max,0)&&!extras.has(row.sku))
    extras.set(row.sku,row.max)
  }
  function add(row,origin){
    const {sku,distributor,offerSku,updated,moq,stock,piecesPerUnit,orderMultiple}=row
    check(bySku.has(sku)&&label(distributor)&&label(offerSku))
    const id=key(distributor,offerSku)
    check(!seen.has(id),'Each supplier listing can be used only once across the bill')
    seen.add(id)
    const reject=reason=>excluded.push({sku,distributor,offerSku,reason})
    if(row.issue)return reject(row.issue)
    if(row.currency!==currency)return reject('different_currency')
    const shop=shops.get(distributor)
    if(!shop)return reject(issues.find(r=>r.distributor===distributor)?.reason??'unknown_shipping')
    const eligible=shop.memberFrom!==null&&row.benefit===shop.rule.program
    if(shop.fee===null&&shop.freeFrom===null&&!eligible)return reject('unknown_shipping')
    if(![piecesPerUnit,orderMultiple].every(v=>count(v)))return reject('confirm_sale_unit')
    if(!count(moq)||!count(stock,0))return reject('check_stock_or_minimum')
    if(stock<roundUp(moq,orderMultiple))return reject('insufficient_stock')
    const stamp=typeof updated==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.test(updated)?Date.parse(updated):NaN
    if(!Number.isFinite(stamp)||stamp>now||now-stamp>86400000)return reject('refresh_required')
    const raw=row.priceBreaks===undefined?[{qty:1,unitPrice:row.unitPrice}]:row.priceBreaks
    if(!Array.isArray(raw)||!raw.length||raw.length>100)return reject('check_price')
    const tiers=[]
    for(const t of raw){
      if(!fields(t,['qty','unitPrice'])||!count(t.qty)||!count(Math.round(t.unitPrice*scale))||
          Math.round(t.unitPrice*scale)/scale!==t.unitPrice||tiers.some(i=>i.qty===t.qty))return reject('check_price')
      tiers.push({qty:t.qty,price:money(t.unitPrice)})
    }
    tiers.sort((a,b)=>a.qty-b.qty)
    const group=available.get(sku)??[]
    check(group.length<32,'At most 32 offers per item')
    group.push({sku,distributor,offerSku,stock,piecesPerUnit,orderMultiple,moq,tiers,updated,origin,eligible,only:row.only})
    available.set(sku,group)
  }
  for(const row of listings){
    check(fields(row,['sku','distributor','offerSku','currency','stock','moq','piecesPerUnit','orderMultiple','unitPrice','priceBreaks','updated','benefit'])&&
      [undefined,'allegroSmart','amazonPrime'].includes(row.benefit)&&
      (row.priceBreaks===undefined||row.unitPrice===undefined))
    add(row,'supplied')
  }
  // Reuse the public mapping contract. No fuzzy matching or automatic substitutions.
  sourceLines(lines,mapping,results,terms,'today',now)
  const saleUnits=new Map(terms.map(t=>[key(t.catalogSku,t.distributor,t.sku),t]))
  for(const {sku,catalogSku} of mapping){
    const p=lookup(catalogSku)
    const records=results.filter(r=>matches(r?.mpn,p.mpn)&&matches(r?.manufacturer,p.maker))
    if(p.reviewFields.length)warnings.push({sku,reason:'check_specifications',fields:p.reviewFields})
    if(records.length!==1||records[0].error||records[0].ambiguous||!Array.isArray(records[0].offers)){
      warnings.push({sku,reason:records.length?'check_result':'no_exact_result'})
      continue
    }
    const record=records[0]
    if(record.distributor_notes?.length)warnings.push({sku,reason:'incomplete_sources'})
    for(const o of record.offers){
      const t=saleUnits.get(key(catalogSku,o.distributor,o.sku))
      const columns=Object.keys(o).filter(k=>/^unit_price_[a-z]{3}$/.test(k))
      const unitPrice=o[columns[0]],code=columns[0]?.slice(-3).toUpperCase()
      const entry={sku,distributor:o.distributor,offerSku:o.sku,currency:code,stock:o.stock,moq:o.moq,updated:o.updated,
        piecesPerUnit:t?.piecesPerUnit,orderMultiple:t?.orderMultiple,only:o.price_for_qty,unitPrice}
      if(columns.length!==1||!count(o.price_for_qty)||typeof unitPrice!=='number'||unitPrice<=0)entry.issue='check_price'
      else if(code==='USD'&&Array.isArray(o.price_breaks)&&o.price_breaks.length){
        const ladder=o.price_breaks.map(b=>({qty:b?.qty,unitPrice:b?.usd})).sort((a,b)=>a.qty-b.qty)
        if(ladder.findLast(b=>b.qty<=o.price_for_qty)?.unitPrice!==unitPrice)entry.issue='conflicting_price_breaks'
        else {entry.priceBreaks=ladder;entry.only=undefined}
      }
      add(entry,'get_part')
    }
  }
  return {shops,available,excluded,warnings,extras}
}

function purchase(offer,units){
  const {stock,moq,orderMultiple,only,tiers,piecesPerUnit}=offer
  if(units>stock||units<moq||units%orderMultiple!==0||(only!==undefined&&units!==only))return null
  const price=priceAt(tiers,units)
  return price?{offer,units,price,cost:checked(units*price),pieces:checked(units*piecesPerUnit)}:null
}

// Every single-supplier option is considered first. A split must be necessary
// at pack/MOQ granularity, unless the caller expressly permits more pieces.
function choices(offers,need,extra,split,budget){
  const options=[],limits=[]
  function save(buys,pieces){
    options.push({buys,extra:pieces-need,parts:buys.reduce((s,b)=>checked(s+b.cost),0)})
  }
  for(const o of offers){
    const m=o.orderMultiple
    const base=roundUp(Math.max(o.moq,Math.ceil(need/o.piecesPerUnit)),m)
    const first=purchase(o,base)
    const upper=Math.min(o.stock,Math.floor(checked(need+extra)/o.piecesPerUnit))
    limits.push(upper)
    const singles=new Set([base])
    if(o.only!==undefined){
      if(o.only<=upper&&o.only>=base)singles.add(o.only)
    }else{
      for(const t of o.tiers){
        const qty=roundUp(t.qty,m)
        const candidate=purchase(o,qty)
        if(first&&candidate&&qty>base&&candidate.cost<=first.cost)singles.add(qty)
      }
      for(let q=base+m;q<=upper;q+=m){
        if(--budget.left<0){budget.limited=true;break}
        singles.add(q)
      }
    }
    for(const q of singles){
      const b=purchase(o,q)
      if(b)save([b],b.pieces)
    }
  }
  if(!split||offers.length<2)return options
  const buys=[]
  const capacity=Array(offers.length+1).fill(0)
  for(let j=offers.length-1;j>=0;j--){
    const o=offers[j]
    capacity[j]=Math.min(need,capacity[j+1]+o.stock*o.piecesPerUnit)
  }
  function visit(index,pieces){
    for(let i=index;i<offers.length;i++){
      const o=offers[i],step=o.orderMultiple
      const remaining=need-pieces
      if(capacity[i]<remaining)break
      const requiredHere=Math.ceil(Math.max(0,remaining-capacity[i+1])/o.piecesPerUnit)
      const min=o.only??roundUp(Math.max(o.moq,requiredHere),step)
      const smallestFull=roundUp(Math.max(o.moq,Math.ceil((need-pieces)/o.piecesPerUnit)),step)
      const max=Math.min(o.stock,Math.max(smallestFull,limits[i]-Math.floor(pieces/o.piecesPerUnit)))
      if(!buys.length&&i===offers.length-1)break
      for(let q=min;q<=max;q+=step){
        if(--budget.left<0){budget.limited=true;return}
        const b=purchase(o,q)
        if(b&&b.pieces<need){
          const n=checked(pieces+b.pieces)
          buys.push(b)
          if(n<need)visit(i+1,n)
          else if(n<=need+extra||buys.every(x=>{
            const {moq,orderMultiple,piecesPerUnit}=x.offer
            const decrement=x.units-orderMultiple<moq?x.pieces:orderMultiple*piecesPerUnit
            return n-decrement<need
          }))save(buys.slice(),n)
          buys.pop()
        }
        if(o.only!==undefined||budget.limited)break
      }
      if(budget.limited)return
    }
  }
  visit(0,0)
  return options
}

function extend(state,option){
  const totals=new Map(state.totals),ineligible=new Set(state.ineligible)
  for(const b of option.buys){
    const id=b.offer.distributor
    if(!b.offer.eligible)ineligible.add(id)
    totals.set(id,checked((totals.get(id)??0)+b.cost))
  }
  return {totals,ineligible,parts:checked(state.parts+option.parts),extra:checked(state.extra+option.extra),prev:state,option}
}
function tariff(s,value,ineligible){
  const member=ineligible?null:s.memberFrom
  const limit=member===null?s.freeFrom:s.freeFrom===null?member:Math.min(member,s.freeFrom)
  const threshold=s.freeFrom!==null&&value>=s.freeFrom
  const benefit=member!==null&&value>=member
  const postage=threshold||benefit?0:s.fee
  const reason=s.fee===0?'free_rate':threshold?'threshold':benefit?s.rule.program:'standard'
  const remaining=limit===null||postage===0?null:Math.max(0,limit-value)
  return {postage,limit,remaining,reason}
}
function charge(state,shops,unknown){
  let shipping=0,nonPreferred=0
  for(const [id,value] of state.totals)if(value<shops.get(id).minimum)return null
  let incomplete=false
  for(const [id,value] of state.totals){
    if(shops.get(id).rule.preferred===false)nonPreferred++
    const {postage}=tariff(shops.get(id),value,state.ineligible.has(id))
    if(postage===null){unknown?.add(id);incomplete=true;continue}
    shipping=checked(shipping+postage)
  }
  return incomplete?null:{...state,shipping,nonPreferred,total:checked(state.parts+shipping)}
}
function describe(state,shops){
  if(!state)return null
  const packages=new Map()
  for(const [distributor,value] of state.totals){
    const s=shops.get(distributor)
    const blocked=state.ineligible.has(distributor)
    const {postage,limit,remaining,reason}=tariff(s,value,blocked)
    const delivery={...s.rule,reason,baseFee:s.fee===null?null:amount(s.fee),
      gapToFree:remaining===null?null:amount(remaining),
      ...(s.memberFrom!==null&&blocked?{inactiveReason:'offer_not_confirmed'}:{})}
    packages.set(distributor,{distributor,parts:amount(value),shipping:amount(postage),total:amount(value+postage),
      minimum:amount(s.minimum),freeFrom:limit===null?null:amount(limit),delivery,items:[]})
  }
  for(let s=state;s.option;s=s.prev){
    for(const b of s.option.buys){
      const o=b.offer
      packages.get(o.distributor).items.push({sku:o.sku,offerSku:o.offerSku,units:b.units,piecesPerUnit:o.piecesPerUnit,
        pieces:b.pieces,unitPrice:amount(b.price),subtotal:amount(b.cost),updated:o.updated,origin:o.origin})
    }
  }
  return {total:amount(state.total),parts:amount(state.parts),shipping:amount(state.shipping),
    supplierCount:packages.size,extraPieces:state.extra,orders:[...packages.values()]}
}
const byPrice=(a,b)=>a.total-b.total||a.nonPreferred-b.nonPreferred||a.totals.size-b.totals.size||a.extra-b.extra
const byCount=(a,b)=>a.totals.size-b.totals.size||byPrice(a,b)
const byParts=(a,b)=>a.parts-b.parts||a.extra-b.extra
function solve(rows,shops,maxSuppliers,budget){
  const empty={totals:new Map(),ineligible:new Set(),parts:0,extra:0}
  let states=[empty],baseline=empty
  const order=[...shops.keys()].sort()
  // Keep the cheapest path per vendor set, threshold progress and eligibility.
  function signature(s){
    // An ineligible line can disable a membership for a whole shipment.
    return order.map(id=>s.totals.has(id)?String(Math.min(s.totals.get(id),shops.get(id).cap))+
      (shops.get(id).memberFrom!==null&&s.ineligible.has(id)?'!':''):'-').join(',')
  }
  let steps=0
  for(const options of rows){
    options.sort(byParts)
    baseline=extend(baseline,options[0])
    const next=new Map()
    outer: for(const state of states){
      for(const option of options){
        if(++steps>500000||next.size>=12000){budget.limited=true;break outer}
        const s=extend(state,option)
        if(s.totals.size>maxSuppliers)continue
        const k=signature(s),old=next.get(k)
        if(!old||byParts(s,old)<0)next.set(k,s)
      }
    }
    states=[...next.values()]
    if(!states.length)break
  }
  const unknown=new Set()
  const finals=states.map(s=>charge(s,shops,unknown)).filter(Boolean)
  const best=finals.sort(byPrice)[0],fewest=finals.sort(byCount)[0]
  // Show the cheapest single-shop receipts to make a close call auditable.
  const preferred=finals.filter(s=>!s.nonPreferred).sort(byPrice)[0]
  const singles=new Map()
  for(const candidate of finals){
    if(candidate.totals.size!==1)continue
    const distributor=candidate.totals.keys().next().value
    if(!singles.has(distributor)){
      const quote=tariff(shops.get(distributor),candidate.parts,candidate.ineligible.has(distributor))
      singles.set(distributor,{distributor,parts:amount(candidate.parts),shipping:amount(candidate.shipping),
        total:amount(candidate.total),deliveryReason:quote.reason,gapToFree:quote.remaining===null?null:amount(quote.remaining)})
    }
  }
  const naive=best&&baseline.totals.size<=maxSuppliers?charge(baseline,shops):null
  return {shippingToConfirm:[...unknown],
    ...([...shops.values()].some(s=>s.rule.preferred!==undefined)?{
      preferredOnly:describe(preferred,shops),
      premiumForPreferred:preferred&&best&&!budget.limited?amount(preferred.total-best.total):null}:{}),
    cheapest:describe(best,shops),singleSupplierTotals:[...singles.values()],fewestSuppliers:describe(fewest,shops),
    cheapestLines:naive?{parts:amount(naive.parts),shipping:amount(naive.shipping),total:amount(naive.total),supplierCount:naive.totals.size}:null,
    savingsVsCheapestLines:naive&&best&&!budget.limited?amount(naive.total-best.total):null,
    premiumForFewest:best&&!budget.limited?amount(fewest.total-best.total):null}
}

function scenario(lines,data,input,when,now){
  const {available,shops,extras}=data
  const needs=[],unresolved=[],rows=[],deliveryChecks=[]
  const prefs=input.shopping??{},max=prefs.maxDeliveryDays
  const waits=when==='afterDelivery'&&lines.some(l=>l.purchaseNeeded!==null&&l.missing>l.purchaseNeeded)
  const delay=waits?input.waitDays:0
  const missingWait=max!==undefined&&waits&&delay===undefined
  const lateWait=waits&&max!==undefined&&delay>max
  const skipped=new Map()
  for(const [id,shop] of shops){
    const {deliveryMethod,deliveryDays,method}=shop.rule
    let reason
    if(prefs.deliveryMethods&&!prefs.deliveryMethods.includes(deliveryMethod)){
      const anyPickup=method==='pickup'&&prefs.deliveryMethods.includes('point')&&prefs.deliveryMethods.includes('locker')
      if(!anyPickup)reason=deliveryMethod||method==='pickup'&&!prefs.deliveryMethods.some(m=>m!=='courier')?'method_excluded':'confirm_method'
    }
    if(!reason&&max!==undefined){
      if(deliveryDays===undefined)reason='confirm_delivery_days'
      else if(deliveryDays+delay>max)reason='delivery_too_late'
    }
    if(reason)skipped.set(id,reason)
  }
  const budget={left:50000,limited:false}
  for(const line of lines){
    const need=when==='today'?line.missing:line.purchaseNeeded
    const {sku}=line
    check(need===null||count(need,0))
    if(need===0)continue
    needs.push({sku,need})
    if(need===null){unresolved.push({sku,reason:'unknown_stock'});continue}
    const offers=(available.get(sku)??[]).filter(o=>{
      const reason=skipped.get(o.distributor)
      if(!reason)return true
      deliveryChecks.push({sku,distributor:o.distributor,reason})
      return false
    })
    const options=choices(offers,need,extras.get(sku)??0,input.allowSplit!==false,budget)
    if(!options.length){
      const reasons=[...new Set([...data.excluded,...data.warnings,...deliveryChecks].filter(x=>x.sku===sku&&x.reason!=='check_specifications').map(x=>x.reason))]
      unresolved.push({sku,reason:offers.length?'insufficient_stock_or_reprice':reasons.length===1?reasons[0]:'no_eligible_offer'})
    }else rows.push(options)
  }
  if(missingWait||lateWait){
    return {status:missingWait?'confirm_wait':'wait_too_long',complete:false,optimal:false,needs,unresolved,
      deliveryChecks,shippingToConfirm:[],requests:[],cheapest:null,fewestSuppliers:null,partial:null,
      savingsVsCheapestLines:null}
  }
  const result=solve(rows,shops,input.maxSuppliers??50,budget)
  for(const x of deliveryChecks)if(x.reason.startsWith('confirm_')&&!result.shippingToConfirm.includes(x.distributor))result.shippingToConfirm.push(x.distributor)
  const complete=!unresolved.length&&Boolean(result.cheapest)
  const pending=new Set(needs.map(n=>n.sku))
  for(const x of data.excluded){
    if(pending.has(x.sku)&&['unknown_shipping','refresh_shipping_rules','check_destination','confirm_shipping_eligibility'].includes(x.reason)
      &&!result.shippingToConfirm.includes(x.distributor))result.shippingToConfirm.push(x.distributor)
  }
  const uncertain=Boolean(result.shippingToConfirm.length)
  if(uncertain){
    result.savingsVsCheapestLines=null
    result.premiumForFewest=null
    if(result.preferredOnly)result.premiumForPreferred=null
  }
  const status=budget.limited?'search_limit':!needs.length?'covered':unresolved.length?'incomplete':
    uncertain?'confirm_shipping':
    !complete?'constraints_infeasible':'compared'
  if(complete&&!budget.limited&&!uncertain&&[...shops.values()].some(s=>s.memberFrom!==null)){
    // Re-optimize instead of subtracting postage from a potentially different winning store.
    const ordinary=new Map([...shops].map(([id,s])=>[id,{...s,memberFrom:null}]))
    const comparisonBudget={limited:false}
    const other=solve(rows,ordinary,input.maxSuppliers??50,comparisonBudget)
    const known=other.cheapest&&!comparisonBudget.limited&&!other.shippingToConfirm.length
    const compare=(label)=>known?{without:other[label].total,
      savings:amount(money(other[label].total,true)-money(result[label].total,true))}:null
    result.membershipComparison={cheapest:compare('cheapest'),fewestSuppliers:compare('fewestSuppliers'),
      shippingToConfirm:other.shippingToConfirm,subscriptionCostsIncluded:false}
  }
  const {requests}=sourceLines(lines,input.mapping??[],input.results,input.terms,when,now)
  return {status,complete,optimal:complete&&!budget.limited&&!uncertain,deliveryChecks,needs,unresolved,requests,shippingToConfirm:result.shippingToConfirm,
    ...(complete?result:{cheapest:null,fewestSuppliers:null,savingsVsCheapestLines:null,
      partial:rows.length&&result.cheapest?result.cheapest:null,partialSingleSupplierTotals:rows.length?result.singleSupplierTotals:[]})}
}

export function cartLines(lines,input,now=Date.now()){
  if(input.shopping!==undefined)input=withPreferences(input,input.shopping)
  check(input.waitDays===undefined||count(input.waitDays,0)&&input.waitDays<=730)
  check(fields(input,['shopping','waitDays','destination','memberships','shipping','listings','currency','maxSuppliers','allowSplit','extraPieces','when','results','mapping','terms']))
  check(input.maxSuppliers===undefined||count(input.maxSuppliers))
  check(input.allowSplit===undefined||typeof input.allowSplit==='boolean')
  const when=input.when===undefined?'both':input.when
  check(['both','today','afterDelivery'].includes(when))
  const data=normalize(lines,input,now)
  const report={...flags,...(input.shopping?{shoppingProfileApplied:true}:{}),currency:input.currency,...(input.destination?{destination:input.destination}:{}),excluded:data.excluded,warnings:data.warnings,
    note:'Alternatives, never additive. Only eligible offers and selected shipping rules. Existing memberships only, no subscription fees. Taxes, assembly and import costs excluded unless already included. Verify before purchase.'}
  for(const timing of ['today','afterDelivery']){
    if(when==='both'||when===timing)report[timing]=scenario(lines,data,input,timing,now)
  }
  return report
}
export function cart(input,now=Date.now()){
  const {plan:bill,...config}=input
  const {items}=plan(bill)
  const lines=items.map((r,i)=>({sku:r.sku,kind:bill.items[i].shared===undefined?'part':'tool',
    missing:r.missingNow??null,purchaseNeeded:r.missingAfterDelivery??null}))
  return cartLines(lines,config,now)
}
export function demoInput(now=Date.now()){
  const updated=new Date(now).toISOString()
  const listing=(sku,distributor,piecesPerUnit,unitPrice)=>({sku,distributor,offerSku:distributor+'-'+sku,
    currency:'PLN',stock:20,moq:1,piecesPerUnit,orderMultiple:1,unitPrice,updated})
  return {currency:'PLN',plan:{copies:1,items:[
    {sku:'PLATE',perBuild:4,onHand:0},
    {sku:'M3',perBuild:12,onHand:4,reserved:2,incomingFree:5}]},
    shipping:[{distributor:'A',fee:9,freeFrom:25},{distributor:'B',fee:6}],
    listings:[listing('PLATE','A',1,3),listing('PLATE','B',1,3.5),listing('M3','A',5,7),listing('M3','B',5,4)]}
}
if(process.argv[1]&&pathToFileURL(realpathSync(process.argv[1])).href===import.meta.url){
  try{
    const args=process.argv.slice(2)
    const skip=args[0]==='--no-profile'
    if(skip)args.shift()
    const [arg,...rest]=args
    if(!arg||rest.length)throw Error()
    if(arg==='--example')console.log(JSON.stringify(demoInput(),null,2))
    else{
      const demo=arg==='--demo'
      const input=demo?demoInput():JSON.parse(readFileSync(arg==='-'?0:arg,'utf8'))
      if(!demo&&!skip&&input.shopping===undefined){
        const {readShopping}=await import('./shopping.mjs')
        const {profile}=readShopping()
        if(profile)input.shopping=profile
      }
      console.log(JSON.stringify({demo,...cart(input)},null,2))
    }
  }catch{
    console.error(JSON.stringify({...flags,error:'Use --demo, --example, [--no-profile] FILE.json or -. Check destination, profile, listings, units and shipping.'}))
    process.exitCode=1
  }
}
