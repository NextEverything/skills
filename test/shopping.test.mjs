import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,existsSync,rmSync,statSync,symlinkSync,chmodSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {preferences} from '../skills/next-everything/scripts/preferences.mjs'
import {deliveryExample} from '../skills/next-everything/scripts/shipping.mjs'
import {cart} from '../skills/next-everything/scripts/cart.mjs'
const now=Date.parse('2026-12-30T12:00Z')
const example=()=>{const x=deliveryExample(now);delete x.memberships;return x}
const profile={destination:'PL',memberships:{allegroSmart:'current',amazonPrime:true}}
const run=(p,base=example())=>cart({...base,shopping:p},now)
test('only explicit preferences, no personal data, unrecognized items or invalid limits',()=>{
  for(const p of [{address:'private'},{payment:true},{destination:'pl'},{memberships:{amazonPrime:true}},
    {destination:'PL',memberships:{allegroSmart:true}},{maxDeliveryDays:-1},{maxDeliveryDays:1.5},
    {preferredSellers:['https://example.com']},{deliveryMethods:['drive']},{deliveryMethods:['point','point']}])assert.throws(()=>preferences(p))
  assert.deepEqual(preferences({preferredSellers:[],deliveryMethods:[]}),{})
})
test('apply defaults, per-basket disable and reject cross-country carryover',()=>{
 const x=example();delete x.destination
 assert.equal(run(profile,x).today.cheapest.total,49.9)
 assert.equal(x.destination,undefined)
 x.memberships={allegroSmart:false}
 assert.equal(run(profile,x).today.cheapest.total,52)
 x.destination='DE';assert.throws(()=>run(profile,x))
})
test('favorites win ties and get a separate price without silently increasing the cost',()=>{
 const p={...profile,preferredSellers:['amazon']}
 let t=run(p).today
 assert.equal(t.cheapest.total,49.9)
 assert.equal(t.preferredOnly.total,52)
 assert.equal(t.premiumForPreferred,2.1)
 const x=example();x.listings[1].unitPrice=24.95
 t=run(p,x).today
 assert.equal(t.cheapest.orders[0].distributor,'amazon:B')
 assert.equal(run({...profile,preferredSellers:['other']}).today.preferredOnly,null)
})
test('accept only the selected methods, retain verified channels and check unknown methods',()=>{
 const courier={...profile,deliveryMethods:['courier']}
 assert.equal(run(courier).today.cheapest.total,52)
 assert.equal(run({...profile,deliveryMethods:['locker']}).today.cheapest.total,49.90)
 const x=example();delete x.shipping[1].deliveryMethod
 const t=run(courier,x).today
 assert.equal(t.optimal,false)
 assert.ok(t.deliveryChecks.some(v=>v.reason==='confirm_method'))
 assert.equal(t.cheapest.orders[0].distributor,'kamami')
 assert.equal(t.cheapest.orders[0].delivery.method,'gls-courier')
 assert.equal(run({...profile,deliveryMethods:['point']}).today.cheapest,null)
})
test('unknown days cannot meet a deadline. Waiting consumes the same deadline',()=>{
 const p={...profile,maxDeliveryDays:1}
 const x=example()
 assert.equal(run(p,x).today.cheapest.total,52)
 assert.equal(run(p,x).afterDelivery.status,'wait_too_long')
 delete x.waitDays
 assert.equal(run(p,x).afterDelivery.status,'confirm_wait')
 delete x.shipping[1].deliveryDays
 const t=run(p,x).today
 assert.equal(t.cheapest,null)
 assert.ok(t.deliveryChecks.some(r=>r.reason==='confirm_delivery_days'))
 assert.equal(run({...p,maxDeliveryDays:3}).afterDelivery.cheapest.total,26)
 assert.equal(run({...p,maxDeliveryDays:0}).today.cheapest,null)
})
test('shopping commands work through an installed skill directory symlink',t=>{
 const home=mkdtempSync(join(tmpdir(),'next-linked-'))
 t.after(()=>rmSync(home,{force:true,recursive:true}))
 const link=join(home,'next-everything')
 symlinkSync(fileURLToPath(new URL('../skills/next-everything/',import.meta.url)),link,'dir')
 function linked(args,input){
  const res=spawnSync(process.execPath,[join(link,'scripts','shopping.mjs'),...args],{
   env:{HOME:home,PATH:process.env.PATH},cwd:home,input,encoding:'utf8'
  })
  assert.equal(res.status,0,res.stderr)
  assert.ok(res.stdout.trim(),'expected a JSON response')
  return JSON.parse(res.stdout)
 }
 assert.equal(linked(['show']).configured,false)
 const saved=linked(['save','-'],JSON.stringify(profile))
 assert.deepEqual(linked(['show']).profile,profile)
 assert.equal(linked(['clear',saved.revision]).configured,false)
})
test('CLI persists only to a private per-user file across projects. Stale edits fail. Clearing removes it',t=>{
 const home=mkdtempSync(join(tmpdir(),'next-shopping-'))
 t.after(()=>rmSync(home,{force:true,recursive:true}))
 const file=join(home,'.next-workshop','shopping.json')
 function invoke(name,args,data,expected=0){
  const path=fileURLToPath(new URL('../skills/next-everything/scripts/'+name+'.mjs',import.meta.url))
  const res=spawnSync(process.execPath,[path,...args],{env:{HOME:home,PATH:process.env.PATH},cwd:home,input:data?JSON.stringify(data):undefined,encoding:'utf8'})
  assert.equal(res.status,expected,res.stderr)
  return JSON.parse(expected?res.stderr:res.stdout)
 }
 assert.equal(invoke('shopping',['show']).configured,false)
 assert.equal(existsSync(file),false)
 const a=invoke('shopping',['save','-'],profile)
 assert.equal(statSync(file).mode&0o777,0o600)
 assert.equal(invoke('shopping',['save','-'],profile,2).code,'STALE_PROFILE')
 const x=deliveryExample();delete x.memberships
 assert.equal(invoke('cart',['-'],x).shoppingProfileApplied,true)
 assert.equal(invoke('cart',['--no-profile','-'],x).shoppingProfileApplied,undefined)
 assert.equal(invoke('cart',['--demo']).shoppingProfileApplied,undefined)
 const b=invoke('shopping',['save','-',a.revision],{maxDeliveryDays:2})
 assert.equal(invoke('shopping',['clear',a.revision],null,2).code,'STALE_PROFILE')
 assert.deepEqual(invoke('shopping',['show']).profile,{maxDeliveryDays:2})
 chmodSync(file,0o644)
 assert.equal(invoke('shopping',['show'],null,2).code,'PRIVATE_FILE_REQUIRED')
 chmodSync(file,0o600)
 invoke('shopping',['clear',b.revision])
 assert.equal(existsSync(file),false)
 symlinkSync(file+'.other',file)
 assert.equal(invoke('shopping',['show'],null,2).code,'INVALID_PROFILE')
})
