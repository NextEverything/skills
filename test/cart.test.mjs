import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {cart,demoInput} from '../skills/next-everything/scripts/cart.mjs'

const now=Date.parse('2026-03-10T12:00Z')
const updated=new Date(now).toISOString()
const line=(sku='K',perBuild=1)=>({sku,perBuild,onHand:0})
const shop=(distributor,fee=0)=>({distributor,fee})
const offer=(distributor,unitPrice,sku='K',extra={})=>({sku,offerSku:distributor+'-'+sku,distributor,
  stock:30,piecesPerUnit:1,orderMultiple:1,moq:1,currency:'PLN',updated,unitPrice,...extra})
const make=(qty,listings,config={})=>({currency:'PLN',plan:{copies:1,items:[line('K',qty)]},shipping:[shop('A'),shop('B')],listings,...config})
const compare=input=>cart(input,now).today
test('whole orders beat the cheapest lines; deliveries move the winning store',()=>{
  const data=demoInput(now),copy=structuredClone(data)
  const {today:t,afterDelivery:a}=cart(data,now)
  assert.deepEqual(data,copy)
  assert.equal(t.cheapestLines.total,35)
  assert.equal(t.cheapest.total,26)
  assert.equal(t.cheapest.shipping,0)
  assert.deepEqual(t.singleSupplierTotals.map(x=>x.total),[26,28])
  assert.equal(t.cheapest.orders[0].distributor,'A')
  assert.equal(t.savingsVsCheapestLines,9)
  assert.equal(a.cheapest.total,24)
  assert.equal(a.cheapest.orders[0].distributor,'B')
  assert.equal(a.cheapest.shipping,6)
  assert.equal(a.cheapestLines.total,31)
  assert.equal(a.savingsVsCheapestLines,7)
})
test('fewest sellers and a hard limit on sellers',()=>{
  const x={...demoInput(now),shipping:[shop('A'),shop('B')]}
  const v=compare(x)
  assert.equal(v.cheapest.supplierCount,2)
  assert.equal(v.cheapest.total,20)
  assert.equal(v.fewestSuppliers.total,22)
  assert.equal(v.premiumForFewest,2)
  assert.equal(compare({...x,maxSuppliers:1}).cheapest.total,22)
  assert.equal(compare({...x,maxSuppliers:1,listings:[x.listings[0],x.listings[3]]}).status,'constraints_infeasible')
})
test('packs, required minimum, multiples, optional overage for free shipping and volume discounts',()=>{
  const r=compare(make(5,[offer('A',1,'K',{piecesPerUnit:3,moq:3,orderMultiple:2})]))
  assert.equal(r.cheapest.parts,4)
  assert.equal(r.cheapest.extraPieces,7)
  const options=make(9,[offer('A',1)],{shipping:[{...shop('A',7),freeFrom:10}]})
  assert.equal(compare(options).cheapest.total,16)
  assert.equal(compare({...options,extraPieces:[{sku:'K',max:1}]}).cheapest.total,10)
  const tiers=offer('A',undefined,'K',{priceBreaks:[{qty:1,unitPrice:1},{qty:10,unitPrice:0.8}]})
  const discounted=compare(make(9,[tiers])).cheapest
  assert.deepEqual([discounted.total,discounted.extraPieces],[8,1])
  assert.equal(compare(make(9,[{...tiers,stock:9}])).cheapest.total,9)
})
test('a split respects stock, one shipping fee per seller and merchandise minimum',()=>{
  const x=make(7,[offer('A',1,'K',{stock:3}),offer('B',2,'K',{stock:5})],
      {shipping:[shop('A',1),{...shop('B',2),minimum:10}]})
  const v=compare(x)
  assert.equal(v.cheapest.total,15)
  assert.equal(v.cheapest.orders[0].items[0].units,2)
  assert.equal(compare({...x,allowSplit:false}).status,'incomplete')
  assert.equal(compare({...x,maxSuppliers:1}).status,'constraints_infeasible')
  const same=compare(make(7,[offer('A',1,'K',{stock:3}),offer('A',2,'K',{stock:4,offerSku:'A-other'})],
    {shipping:[shop('A',1)]}))
  assert.equal(same.cheapest.total,12)
  assert.equal(same.cheapest.supplierCount,1)
})
test('direct listings must be explicitly priced, within 24h and shipping known',()=>{
  for(const [changes,reason] of [[{updated:'2026-03-09T11:00Z'},'refresh_required'],[{updated:null},'refresh_required'],
    [{currency:'USD'},'different_currency'],[{orderMultiple:null},'confirm_sale_unit'],[{stock:0},'insufficient_stock'],
    [{moq:0},'check_stock_or_minimum'],[{unitPrice:0},'check_price'],[{unitPrice:0.0000001},'check_price']]){
    const v=compare(make(1,[offer('A',2,'K',changes)]))
    assert.equal(v.cheapest,null)
    assert.equal(v.unresolved[0].reason,reason)
    assert.equal(v.optimal,false)
  }
  assert.equal(compare(make(1,[offer('Z',2)])).unresolved[0].reason,'unknown_shipping')
  assert.equal(compare(make(1,[offer('A',0.000001)])).cheapest.total,0.000001)
})
test('never claim full cost for unknown stock, absent offers or missing tools',()=>{
  const input=demoInput(now)
  input.plan.items.push({sku:'X',perBuild:1},{sku:'T',shared:1,onHand:0})
  const v=compare(input)
  assert.equal(v.status,'incomplete')
  assert.equal(v.unresolved.length,2)
  assert.equal(v.cheapest,null)
  assert.equal(v.partial.total,26)
  const covered=compare({...input,plan:{copies:1,items:input.plan.items.map(row=>({...row,onHand:100}))}})
  assert.equal(covered.cheapest.total,0)
  assert.equal(covered.status,'covered')
})
test('reject ambiguous bids, unknown actions, hidden data and unsafe totals',()=>{
  const o=offer('A',1)
  for(const x of [make(1,[o,o]),make(1,[o],{action:'order'}),make(1,[o],{shipping:[shop('A'),shop('A')]}),
    make(1,[o],{shipping:[shop('A',-1)]}),make(1,[o],{maxSuppliers:0}),make(1,[o],{when:null}),
    make(1,[o],{extraPieces:[{sku:'K',max:-1}]}),make(2,[offer('A',8000000000)])]){
    assert.throws(()=>compare(x))
  }
})
test('get_part data require exact identity, verified units, a priced quantity or a consistent ladder',()=>{
  const o={sku:'W-01',distributor:'A',updated,price_for_qty:7,stock:12,unit_price_usd:1.17,moq:1}
  const record={manufacturer:'WAGO',mpn:'221-415',offers:[o]}
  const data=make(7,[],{currency:'USD',mapping:[{sku:'K',catalogSku:'W5'}],results:[record],
    terms:[{catalogSku:'W5',sku:'W-01',distributor:'A',piecesPerUnit:1,orderMultiple:1}]})
  assert.equal(compare(data).cheapest.total,8.19)
  assert.equal(compare({...data,terms:[]}).cheapest,null)
  assert.equal(compare({...data,results:[{...record,mpn:'221-4150'}]}).cheapest,null)
  assert.equal(compare({...data,results:[{...record,manufacturer:'Unknown'}]}).cheapest,null)
  assert.deepEqual(compare({...data,results:[]}).requests,[{tool:'get_part',arguments:{part:'221-415',manufacturer:'WAGO',qty:7}}])
  data.plan.items[0].incomingFree=2
  assert.equal(cart(data,now).afterDelivery.cheapest,null)
  o.price_breaks=[{qty:1,usd:1.17},{qty:10,usd:0.75}]
  assert.equal(cart(data,now).afterDelivery.cheapest.total,5.85)
  assert.equal(compare(data).cheapest.total,7.5)
  o.price_breaks[0].usd=0.1
  assert.equal(compare(data).cheapest,null)
})
test('quantity search limits are reported and never imply optimality',()=>{
  const v=compare(make(100000,[offer('A',1,'K',{stock:100000}),offer('B',2,'K',{stock:100000})]))
  assert.equal(v.status,'search_limit')
  assert.equal(v.optimal,false)
  assert.equal(v.savingsVsCheapestLines,null)
})
test('CLI demo, example, stdin and no disclosure of input on errors',()=>{
  const script=fileURLToPath(new URL('../skills/next-everything/scripts/cart.mjs',import.meta.url))
  const run=(arg,input='')=>spawnSync(process.execPath,[script,arg],{input,encoding:'utf8',cwd:'/'})
  const demo=JSON.parse(run('--demo').stdout)
  assert.ok(demo.demo&&!demo.orderAuthorized&&!demo.networkUsed&&!demo.inventoryChanged)
  assert.equal(JSON.parse(run('-',run('--example').stdout).stdout).today.cheapest.total,26)
  const bad=run('-','{"private":true}')
  assert.equal(bad.status,1)
  assert.doesNotMatch(bad.stderr,/private/)
})

// Independent exhaustive oracle: enumerate ALL assignments of pieces to A and B,
// then total the two receipts, including minimums and shipping thresholds.
test('400 deterministic baskets agree with exhaustive enumeration',()=>{
  let seed=391
  const rand=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor((seed/4294967296)*n)}
  for(let trial=0;trial<400;trial++){
    const items=[],listings=[]
    const shipping=['A','B'].map(d=>({...shop(d,rand(10)),freeFrom:rand(40),minimum:rand(6)}))
    const allowSplit=trial%3!==0,maxSuppliers=trial%5===0?1:2
    const n=1+rand(4)
    for(let i=0;i<n;i++){
      const sku='P'+i,need=1+rand(6)
      items.push(line(sku,need))
      for(const d of ['A','B'])listings.push(offer(d,1+rand(8),sku,{stock:rand(9)}))
    }
    const totals=[]
    function walk(i,a,b){
      if(i===n){
        let cost=a+b,sellers=0
        for(const [j,value] of [a,b].entries())if(value){
          if(value<shipping[j].minimum)return
          sellers++
          if(value<shipping[j].freeFrom)cost+=shipping[j].fee
        }
        if(sellers<=maxSuppliers)totals.push({cost,sellers})
        return
      }
      const left=listings[2*i],right=listings[2*i+1],d=items[i].perBuild
      for(let x=0;x<=d;x++){
        if(x>left.stock||d-x>right.stock||(!allowSplit&&x&&x<d))continue
        walk(i+1,a+x*left.unitPrice,b+(d-x)*right.unitPrice)
      }
    }
    walk(0,0,0)
    const result=compare({plan:{copies:1,items},currency:'PLN',shipping,listings,maxSuppliers,allowSplit})
    if(!totals.length){assert.equal(result.cheapest,null);continue}
    const min=totals.sort((a,b)=>a.cost-b.cost||a.sellers-b.sellers)[0]
    const few=totals.sort((a,b)=>a.sellers-b.sellers||a.cost-b.cost)[0]
    assert.equal(result.optimal,true)
    assert.deepEqual([result.cheapest.total,result.cheapest.supplierCount],[min.cost,min.sellers])
    assert.deepEqual([result.fewestSuppliers.total,result.fewestSuppliers.supplierCount],[few.cost,few.sellers])
  }
})
