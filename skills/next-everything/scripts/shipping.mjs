// Reviewed delivery terms. All lookups run offline, including membership checks.
import { readFileSync, realpathSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
const catalog=JSON.parse(readFileSync(new URL('../references/shipping.json',import.meta.url),'utf8'))

export function shippingCatalog(now=Date.now()){
  const start=Date.parse(catalog.checked+'T00:00:00Z')
  const until=start+catalog.maxAgeDays*86400000
  return {...structuredClone(catalog),validUntil:new Date(until).toISOString(),
    status:now>=start&&now<until?'current':'review_required',networkUsed:false}
}

export function shippingRules(input,now=Date.now()){
  const {shipping=[],destination,currency,memberships={}}=input
  const verify=ok=>{if(!ok)throw Error('Check shipping profile, destination, membership and seller conditions')}
  verify(destination===undefined||typeof destination==='string'&&/^[A-Z]{2}$/.test(destination))
  verify(memberships&&typeof memberships==='object'&&!Array.isArray(memberships)&&
    Object.keys(memberships).every(k=>['allegroSmart','amazonPrime'].includes(k)))
  verify([undefined,false,'current','legacy'].includes(memberships.allegroSmart))
  verify([undefined,false,true].includes(memberships.amazonPrime))
  const db=shippingCatalog(now), rows=[], issues=[]
  const requested=[...shipping]
  const ids=new Set(requested.map(r=>r.distributor))
  // Only opt into assumptions by declaring a destination and an exact direct-channel ID.
  if(destination===db.destination&&currency===db.currency){
    const vendors=new Set([...(input.listings??[]).map(o=>o.distributor),
      ...(input.results??[]).flatMap(r=>Array.isArray(r?.offers)?r.offers.map(o=>o?.distributor):[])])
    for(const p of db.profiles)if(p.auto&&vendors.has(p.id)&&!ids.has(p.id))
      requested.push({distributor:p.id,profile:p.id})
  }
  verify(requested.length<=50)
  for(const s of requested){
    const {profile,method,distributor,confirmed,deliveryMethod,deliveryDays}=s
    verify(deliveryMethod===undefined||['courier','locker','point'].includes(deliveryMethod))
    verify(deliveryDays===undefined||Number.isSafeInteger(deliveryDays)&&deliveryDays>=0&&deliveryDays<=730)
    if(profile===undefined){
      verify(method===undefined&&confirmed===undefined&&s.fee!==undefined)
      rows.push({...s})
      continue
    }
    const p=db.profiles.find(r=>r.id===profile)
    verify(p&&(confirmed===undefined||typeof confirmed==='boolean'))
    verify(s.freeFrom===undefined||p.program!==undefined)
    const allowed=input.shopping?.deliveryMethods
    const preferCourier=deliveryMethod==='courier'||(!deliveryMethod&&allowed&&!allowed.includes('locker')&&allowed.includes('courier'))
    const channel=method??(p.id==='allegro'?undefined:p.id==='kamami'&&preferCourier?'gls-courier':Object.keys(p.methods)[0])
    verify(typeof channel==='string'&&Object.hasOwn(p.methods,channel))
    if(p.program)verify(typeof distributor==='string'&&distributor.startsWith(p.id+':')&&distributor.slice(p.id.length+1).trim().length>0)
    const reason=destination!==db.destination?'check_destination':currency!==db.currency?'different_currency':
      db.status!=='current'?'refresh_shipping_rules':p.requiresConfirmation&&confirmed!==true?'confirm_shipping_eligibility':null
    if(reason){
      issues.push({distributor,reason,profile,source:p.source})
      continue
    }
    const fee=s.fee??p.methods[channel]
    const rule={profile,method:channel,checked:db.checked,source:p.source,
      feeSource:s.fee!==undefined?'supplied':fee===null?'unknown':'catalog'}
    const detected=channel.endsWith('locker')?'locker':channel.endsWith('courier')?'courier':undefined
    verify(!deliveryMethod||(!detected||deliveryMethod===detected)&&(channel!=='pickup'||deliveryMethod!=='courier'))
    const row={distributor,fee,minimum:s.minimum,rule,deliveryMethod:deliveryMethod??detected,deliveryDays}
    if(p.program){
      const tier=memberships[p.program]===true?'active':memberships[p.program]
      const limit=p.thresholds[tier]?.[channel]
      row.freeFrom=s.freeFrom
      rule.program=p.program
      if(limit===undefined)rule.inactiveReason='membership_not_confirmed'
      else if(p.maxFee!==undefined&&(fee===null||fee>p.maxFee))rule.inactiveReason=fee===null?'confirm_delivery_charge':'charge_exceeds_cap'
      else row.memberFrom=limit
    }else{
      row.freeFrom=p.freeFrom
      // PLN amounts are billed to a grosz. Preserve strict "above" in the source.
      if(p.freeAbove!==undefined){
        row.freeFrom=(Math.round(p.freeAbove*100)+1)/100
        rule.freeAbove=p.freeAbove
      }
    }
    rows.push(row)
  }
  return {rows,issues}
}

export function deliveryExample(now=Date.now()){
  const listing=(distributor,unitPrice,benefit)=>({sku:'SERVO',distributor,offerSku:distributor+'-1',
    currency:'PLN',stock:10,moq:1,piecesPerUnit:1,orderMultiple:1,unitPrice,updated:new Date(now).toISOString(),
    ...(benefit?{benefit}:{})})
  return {destination:'PL',currency:'PLN',waitDays:2,memberships:{allegroSmart:false,amazonPrime:false},
    plan:{copies:1,items:[{sku:'SERVO',perBuild:2,onHand:0,incomingFree:1}]},
    shipping:[{distributor:'allegro:A',profile:'allegro',method:'pickup',fee:10.95,deliveryMethod:'locker',deliveryDays:3},
      {distributor:'amazon:B',profile:'amazon',method:'standard',fee:12.99,deliveryMethod:'courier',deliveryDays:1},
      {distributor:'kamami',profile:'kamami',deliveryDays:2}],
    listings:[listing('allegro:A',24.95,'allegroSmart'),listing('amazon:B',26,'amazonPrime'),listing('kamami',24)]}
}

if(process.argv[1]&&pathToFileURL(realpathSync(process.argv[1])).href===import.meta.url){
  const [arg,...rest]=process.argv.slice(2)
  if(rest.length||![undefined,'--example'].includes(arg)){
    console.error('Use shipping.mjs [--example]');process.exitCode=1
  }else console.log(JSON.stringify(arg?deliveryExample():shippingCatalog(),null,2))
}
