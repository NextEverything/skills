import test from 'node:test'
import assert from 'node:assert/strict'
import {cart} from '../skills/next-everything/scripts/cart.mjs'
import {shippingCatalog,deliveryExample} from '../skills/next-everything/scripts/shipping.mjs'

const now=Date.parse('2026-12-30T12:00Z')
const compare=x=>cart(x,now).today
const pick=x=>compare(x).cheapest?.orders[0]
function one(vendor,price,options={}){
  const x=deliveryExample(now)
  x.plan.items[0].perBuild=1
  const p=vendor.split(':')[0]
  x.shipping=[{distributor:vendor,profile:p,...options}]
  x.listings=[{...x.listings[2],unitPrice:price,distributor:vendor}]
  return x
}
function smart(price=49.9,tier='current',method='pickup'){
  const x=one('allegro:A',price,{fee:10.95,method})
  x.memberships.allegroSmart=tier
  x.listings[0].benefit='allegroSmart'
  return x
}
test('dated catalog has six documented profiles, isolated results and expiry',()=>{
  const db=shippingCatalog(now)
  assert.equal(db.profiles.length,6)
  assert.ok(db.profiles.every(p=>p.source.startsWith('https://')))
  db.profiles[0].methods['gls-locker']=0
  assert.equal(shippingCatalog(now).profiles[0].methods['gls-locker'],8.9)
  const x=smart()
  const expiry=Date.parse(db.validUntil)
  x.listings[0].updated=new Date(expiry).toISOString()
  const expired=cart(x,expiry)
  assert.equal(expired.today.cheapest,null)
  assert.equal(expired.excluded[0].reason,'refresh_shipping_rules')
  assert.equal(shippingCatalog(expiry).status,'review_required')
})
test('exact channels use direct rules automatically. Gross > 500 differs from >= 500',()=>{
  const k=one('kamami',500)
  delete k.shipping
  assert.equal(pick(k).shipping,8.9)
  assert.equal(pick(k).delivery.gapToFree,0.01)
  k.listings[0].unitPrice=500.01
  assert.equal(pick(k).shipping,0)
  assert.equal(pick(one('kamami',40,{method:'inpost-locker'})).shipping,13.9)
  assert.equal(pick(one('kamami',40,{method:'gls-courier'})).shipping,14.9)
  assert.equal(pick(one('botland',500)).shipping,0)
  assert.equal(pick(one('digikey-direct',300)).shipping,0)
  assert.equal(pick(one('digikey-direct',299.99)).shipping,80)
  const d=one('digikey-direct',500)
  d.shipping=[];d.listings[0].distributor='digikey'
  assert.equal(compare(d).cheapest,null)
})
test('uncertain fees cannot become free deliveries or a claim of optimality',()=>{
  const x=one('botland',499)
  assert.equal(compare(x).status,'confirm_shipping')
  assert.equal(compare(x).cheapest,null)
  assert.deepEqual(compare(x).shippingToConfirm,['botland'])
  const y=one('kamami',480)
  x.listings.push(...y.listings)
  const v=compare(x)
  assert.equal(v.cheapest.total,488.9)
  assert.equal(v.optimal,false)
  assert.equal(v.savingsVsCheapestLines,null)
  assert.equal(pick(one('mouser',500,{fee:10})),undefined)
  assert.equal(pick(one('mouser',300,{fee:10,confirmed:true})).shipping,10)
  assert.equal(pick(one('mouser',300.01,{confirmed:true})).shipping,0)
})
test('current Smart minimum is inclusive, older tiers depend on method',()=>{
  assert.equal(pick(smart()).shipping,0)
  assert.equal(pick(smart(49.89)).delivery.gapToFree,.01)
  assert.equal(pick(smart(49.89)).shipping,10.95)
  assert.equal(pick(smart(45,'legacy')).shipping,0)
  assert.equal(pick(smart(64.99,'legacy','courier')).shipping,10.95)
  assert.equal(pick(smart(65,'legacy','courier')).shipping,0)
  assert.equal(pick(smart(49.90,'current','courier')).delivery.reason,'allegroSmart')
  assert.equal(pick(smart(70,false)).shipping,10.95)
})
test('Smart requires verified fee within cap, eligible item, explicit method and seller',()=>{
  const x=smart()
  x.shipping[0].fee=100
  assert.equal(pick(x).shipping,0)
  x.shipping[0].fee=100.01
  assert.equal(pick(x).shipping,100.01)
  delete x.shipping[0].fee
  assert.equal(compare(x).cheapest,null)
  x.shipping[0].fee=8
  delete x.listings[0].benefit
  assert.equal(pick(x).delivery.inactiveReason,'offer_not_confirmed')
  x.listings[0].benefit='amazonPrime'
  assert.equal(pick(x).shipping,8)
  delete x.shipping[0].method
  assert.throws(()=>compare(x))
  assert.throws(()=>compare(one('allegro',55,{method:'pickup',fee:8})))
})
test('never pool two Smart sellers or treat unmarked items as eligible',()=>{
  const x=smart(25)
  x.plan.items.push({sku:'K',perBuild:1,onHand:0})
  x.shipping.push({...x.shipping[0],distributor:'allegro:B'})
  x.listings.push({...x.listings[0],sku:'K',offerSku:'B-1',distributor:'allegro:B'})
  assert.equal(compare(x).cheapest.shipping,21.9)
  x.listings[1].distributor='allegro:A'
  assert.equal(compare(x).cheapest.shipping,0)
  delete x.listings[1].benefit
  assert.equal(compare(x).cheapest.shipping,10.95)
})
test('keep costlier eligible alternative after threshold, even if a cheaper listing from same seller exists',()=>{
  const x=smart(51)
  x.listings.unshift({...x.listings[0],offerSku:'unmarked',unitPrice:50,benefit:undefined})
  assert.equal(pick(x).total,51)
  assert.equal(compare(x).cheapestLines.total,60.95)
  assert.equal(compare(x).savingsVsCheapestLines,9.95)
})
test('Prime needs a verified product and membership, no minimum and no leakage to foreign shops',()=>{
  const x=one('amazon:B',.01,{fee:11})
  x.memberships.amazonPrime=true
  assert.equal(pick(x).shipping,11)
  x.listings[0].benefit='amazonPrime'
  assert.equal(pick(x).shipping,0)
  assert.equal(pick(x).delivery.reason,'amazonPrime')
  delete x.shipping[0].fee
  assert.equal(pick(x).shipping,0)
  assert.equal(compare(x).membershipComparison.cheapest,null)
  x.memberships.amazonPrime=false
  assert.equal(compare(x).cheapest,null)
  x.memberships.amazonPrime=true
  x.destination='DE'
  assert.equal(compare(x).cheapest,null)
  x.destination='PL';x.currency='EUR';x.listings[0].currency='EUR'
  assert.equal(compare(x).cheapest,null)
})
test('memberships change entire seller choice today and after delivery. No purchase, no network',()=>{
  const x=deliveryExample(now)
  const input=structuredClone(x)
  assert.equal(compare(x).cheapest.total,56.9)
  assert.deepEqual(x,input)
  x.memberships.amazonPrime=true
  assert.equal(compare(x).cheapest.total,52)
  x.memberships.allegroSmart='current'
  const r=cart(x,now)
  assert.equal(r.today.cheapest.total,49.9)
  assert.equal(r.afterDelivery.cheapest.total,26)
  assert.deepEqual(r.today.membershipComparison.cheapest,{without:56.9,savings:7})
  assert.deepEqual(r.afterDelivery.membershipComparison.cheapest,{without:32.9,savings:6.9})
  assert.equal(r.afterDelivery.singleSupplierTotals.find(s=>s.distributor==='allegro:A').gapToFree,24.95)
  assert.ok(!r.networkUsed&&!r.inventoryChanged&&!r.orderAuthorized)
})
test('manual threshold still works without memberships. Invalid data fails closed',()=>{
  const x=smart(30,false)
  x.shipping[0].freeFrom=30
  assert.equal(pick(x).shipping,0)
  assert.equal(pick(x).delivery.reason,'threshold')
  assert.throws(()=>compare({...x,memberships:{allegroSmart:true}}))
  assert.throws(()=>compare({...x,memberships:{amazonPrime:'false'}}))
  assert.throws(()=>compare({...x,memberships:{extra:'field'}}))
  assert.throws(()=>compare(one('kamami',20,{method:'unknown'})))
  assert.throws(()=>compare(one('kamami',20,{freeFrom:5})))
  assert.throws(()=>compare(one('kamami',20,{fee:null})))
})
