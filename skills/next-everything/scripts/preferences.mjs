// Shared by the Workshop client, browser editor and offline basket optimizer.
export function preferences(value){
  const check=ok=>{if(!ok)throw Error('INVALID_PREFERENCES')}
  const record=(o,keys)=>check(o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>keys.includes(k)))
  record(value,['destination','memberships','preferredSellers','deliveryMethods','maxDeliveryDays'])
  const {destination,memberships,preferredSellers,deliveryMethods,maxDeliveryDays}=value
  const out={}
  if(destination!==undefined){
    check(typeof destination==='string'&&/^[A-Z]{2}$/.test(destination))
    out.destination=destination
  }
  if(memberships!==undefined){
    record(memberships,['allegroSmart','amazonPrime'])
    check([false,'current','legacy',undefined].includes(memberships.allegroSmart))
    check([false,true,undefined].includes(memberships.amazonPrime))
    if(Object.keys(memberships).length){
      check(destination==='PL')
      out.memberships={...memberships}
    }
  }
  for(const [key,list,valid] of [
    ['preferredSellers',preferredSellers,id=>typeof id==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,62}$/.test(id)],
    ['deliveryMethods',deliveryMethods,id=>['locker','point','courier'].includes(id)]
  ]){
    if(list===undefined)continue
    check(Array.isArray(list)&&list.length<=24&&list.every(valid)&&new Set(list).size===list.length)
    if(list.length)out[key]=[...list]
  }
  if(maxDeliveryDays!==undefined){
    check(Number.isSafeInteger(maxDeliveryDays)&&maxDeliveryDays>=0&&maxDeliveryDays<=365)
    out.maxDeliveryDays=maxDeliveryDays
  }
  return out
}

export function withPreferences(input,profile){
  if(profile===undefined)return input
  const p=preferences(profile)
  const destination=input.destination??p.destination
  if(p.destination&&input.destination!==undefined&&p.destination!==input.destination)throw Error('PROFILE_DESTINATION_MISMATCH')
  const result={...input,shopping:p}
  if(destination)result.destination=destination
  if(p.memberships){
    if(input.memberships!==undefined)preferences({destination,memberships:input.memberships})
    result.memberships={...p.memberships,...input.memberships}
  }
  return result
}
