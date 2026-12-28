import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {plan} from '../skills/next-everything/scripts/plan.mjs'
const script = fileURLToPath(new URL('../skills/next-everything/scripts/plan.mjs',import.meta.url))
const run = row => plan({copies:3,items:[{sku:'A',perBuild:4,...row}]})
test('example matches documented order and tool demand',()=>{
  const result=JSON.parse(execFileSync(process.execPath,[script,'--demo']))
  assert.deepEqual(result.items[0],{sku:'M3-08',required:12,available:6,missingNow:6,missingAfterDelivery:4,packsNow:2,packsAfterDelivery:1,status:'short'})
  assert.equal(result.items[1].required,1)
  assert.equal(result.readyAfterDelivery,false)
})
test('incoming stock cannot make a build ready today',()=>{
  const result=run({onHand:8,incomingFree:4})
  assert.equal(result.readyNow,false)
  assert.equal(result.readyAfterDelivery,true)
  assert.equal(result.items[0].packsNow,null)
  assert.equal(result.items[0].packsAfterDelivery,0)
})
test('unknown stock differs from zero',()=>{
  assert.equal(run({}).readyNow,null)
  assert.equal(run({onHand:0}).items[0].missingNow,12)
  assert.equal(run({onHand:12}).readyNow,true)
})
test('reject ambiguous counts and invalid fields',()=>{
  for (const row of [{pack:0},{onHand:-1},{onHand:null},{reserved:8,onHand:5},{perBuild:1.2},{shared:1},{perBuild:Number.MAX_SAFE_INTEGER},{incoming:4}]) assert.throws(()=>run(row))
  assert.throws(()=>plan({copies:1,items:Array(2).fill({sku:'A',perBuild:1})}))
})
test('do not reflect invalid input',()=>{
  const r=spawnSync(process.execPath,[script,'-'],{input:'Private example',encoding:'utf8'})
  assert.equal(r.status,1)
  assert.doesNotMatch(r.stderr,/Private example/)
})
test('revision comparison keeps the snapshot constant',()=>{
  const item={sku:'M3',perBuild:3,onHand:5,pack:5}
  const before=plan({copies:3,items:[item]})
  const after=plan({copies:3,items:[{...item,perBuild:4}]})
  assert.equal(before.items[0].packsNow,1)
  assert.equal(after.items[0].packsNow,2)
  assert.equal(item.onHand,5)
})

test('two brackets need an extra pack if one screw is reserved',async()=>{
  const {readFileSync}=await import('node:fs')
  const input=JSON.parse(readFileSync(new URL('../examples/two-brackets.json',import.meta.url)))
  const screws=plan(input).items.find(x=>x.sku==='M3-08')
  assert.equal(screws.missingNow,6)
  assert.equal(screws.packsNow,2)
  input.items.find(x=>x.sku==='M3-08').reserved=0
  assert.equal(plan(input).items.find(x=>x.sku==='M3-08').packsNow,1)
})

test('the standalone skill carries the full repository license',async()=>{
  const {readFileSync}=await import('node:fs')
  const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
  assert.match(read('LICENSE'),/^MIT License\n\nCopyright \(c\) 2026 Next Everything Inc\./)
  assert.equal(read('skills/next-everything/LICENSE'),read('LICENSE'))
  assert.match(read('skills/next-everything/SKILL.md'),/^license: MIT$/m)
})
