import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {source} from '../skills/next-everything/scripts/source.mjs'
const now=Date.parse('2026-03-10T12:00:00Z')
const base={plan:{copies:1,items:[{sku:'private label',perBuild:8,onHand:5,reserved:1,incomingFree:2},
  {sku:'TOOL',shared:1,onHand:0},{sku:'SPARE',perBuild:1,onHand:1},{sku:'UNKNOWN',perBuild:1},{sku:'No mapping',perBuild:1,onHand:0}]},
  mapping:[{sku:'private label',catalogSku:'MG90S'}]}
const terms=[{catalogSku:'MG90S',distributor:'Example',sku:'SERVO-123',piecesPerUnit:1,orderMultiple:1}]
const offer={distributor:'Example',sku:'SERVO-123',moq:1,stock:20,updated:'2026-03-10T10:00+00:00',unit_price_usd:1.75,price_for_qty:2,
  price_breaks:[{qty:1,usd:1.75},{qty:5,usd:1.1}]}
const rec={mpn:'MG90S',manufacturer:'TowerPro',offers:[offer]}
const query=(row={},extra={})=>source({...base,terms,results:[{...rec,offers:[{...offer,...row}]}],...extra},now)
const quote=(...args)=>query(...args).items[0].offers[0]
test('discloses only catalog identity and chosen shortage, never the bill',()=>{
  const r=source(base)
  assert.deepEqual(r.requests,[{tool:'get_part',arguments:{part:'MG90S',manufacturer:'TowerPro',qty:2}}])
  assert.deepEqual(r.items.map(i=>i.status),['lookup_required','tool','covered','unknown_stock','unmapped'])
  assert.equal(source({...base,when:'today'}).requests[0].arguments.qty,4)
  assert.deepEqual(source({...base,plan:{copies:1,items:[{...base.plan.items[0],incomingFree:4}]}}).requests,[])
  assert.equal(r.orderAuthorized||r.networkUsed||r.inventoryChanged,false)
  assert.deepEqual(query().requests,[])
})
test('unverified mappings, similar parts, different manufacturers and tools never produce estimates',()=>{
  for(const entry of [{sku:'TOOL',catalogSku:'W5'},{sku:'SPARE',catalogSku:'MG90S'},
    {sku:'SPARE',catalogSku:'TowerPro MG90S'},{sku:'SPARE',catalogSku:'MG90S-3'},base.mapping[0]]){
    assert.throws(()=>source({...base,mapping:[...base.mapping,entry]}))
  }
  for(const results of [[{...rec,mpn:'MG90S-3'}],[{...rec,manufacturer:'Unknown'}],[rec,rec],[{...rec,ambiguous:true}],
    [{error:'no match',similar:[rec]}],[{...rec,offers:[]}]]){
    assert.ok(!query({},{results}).items[0].offers?.length)
  }
  assert.equal(quote({},{terms:[]}).status,'confirm_sale_unit')
  assert.equal(quote({},{terms:[{...terms[0],sku:'other'}]}).subtotal,null)
})
test('minimum, full sales units, increments and tier pricing use supplier units',()=>{
  assert.equal(quote().subtotal,3.5)
  const q=quote({moq:3,price_for_qty:3},{terms:[{...terms[0],piecesPerUnit:2,orderMultiple:5}]})
  assert.deepEqual([q.units,q.extraPieces,q.subtotal,q.currency],[5,8,5.5,'USD'])
  assert.equal(quote({unit_price_usd:0.000001}).subtotal,0.000002)
  assert.equal(quote({stock:1}).status,'insufficient_stock')
  assert.equal(quote({price_breaks:[]},{when:'today'}).status,'reprice')
  assert.equal(quote({price_breaks:[{qty:1,usd:5}]},{when:'today'}).status,'reprice')
  assert.equal(quote({price_breaks:[{qty:1,usd:1.75},{qty:1,usd:4}]},{when:'today'}).status,'reprice')
})
test('do not return a subtotal with stale, unpriced or inconsistent evidence',()=>{
  for(const change of [{stock:null},{moq:0},{price_for_qty:null},{unit_price_eur:1},{unit_price_usd:0},
    {unit_price_usd:1.0000001},{updated:null},{updated:'2026-03-09T10:00Z'},{updated:'2026-03-10T12:03:00Z'}]){
    assert.equal(quote(change).subtotal,null)
  }
  assert.throws(()=>quote({},{terms:[...terms,...terms]}))
  assert.throws(()=>quote({},{terms:[{...terms[0],orderMultiple:0}]}))
  assert.equal(query({},{results:[{...rec,distributor_notes:['untrusted']}] }).items[0].incompleteSources,true)
})
test('CLI demo from outside checkout, private error data and unknown actions',()=>{
  const script=fileURLToPath(new URL('../skills/next-everything/scripts/source.mjs',import.meta.url))
  const run=(arg,input='')=>spawnSync(process.execPath,[script,arg],{input,cwd:'/',encoding:'utf8'})
  assert.equal(JSON.parse(run('--demo').stdout).requests[0].arguments.qty,2)
  assert.equal(JSON.parse(run('-',JSON.stringify(base)).stdout).items[0].need,2)
  const bad=run('-',JSON.stringify({...base,action:'place_order'}))
  assert.equal(bad.status,1)
  assert.doesNotMatch(bad.stderr,/private label|place_order/)
})
