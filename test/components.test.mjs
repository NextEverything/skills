import {test} from 'node:test'
import assert from 'node:assert/strict'
import {lookup} from '../skills/next-everything/scripts/component.mjs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
const cli=(...args)=>spawnSync(process.execPath,[fileURLToPath(new URL('../skills/next-everything/scripts/component.mjs',import.meta.url)),...args],{encoding:'utf8'})
test('exact parts and individual dimensions only',()=>{
  assert.equal(lookup('PCA9685').status,'unknown_component')
  assert.equal(lookup('Adafruit 815').sku,'ADAFRUIT-815')
  assert.equal(lookup('WAGO 221-415','depth_mm').value,18.6)
  assert.equal(lookup('WAGO 221-415','width_mm').value,null)
  assert.equal(lookup('MG90S','flange_hole_pitch_mm').value,null)
  assert.equal(lookup('MG90S','toString').status,'unknown_field')
  assert.equal(lookup('FS90R','no_load_rpm_at_4_8V').value,80)
})
test('installer snapshot has references and structured review results',()=>{
  const list=JSON.parse(cli('--list').stdout)
  assert.equal(list.length,10)
  for(const {sku} of list){
    const p=lookup(sku)
    assert.equal(p.fitVerified,false)
    for(const f of Object.values(p.facts)){
      assert.equal(f.value===null, f.needsConfirmation)
      for(const row of f.observations)assert.match(p.sourceLinks[row.source].url,/^https:\/\//)
    }
  }
  const r=cli('FS90R','no_load_rpm_at_6V')
  assert.equal(r.status,2)
  assert.equal(JSON.parse(r.stdout).value,null)
  assert.equal(cli('MG90S').status,0)
})
