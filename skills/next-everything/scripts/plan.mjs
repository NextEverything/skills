// Local, read-only bill of materials planner. No external dependencies.
import { readFileSync, realpathSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

function check(condition, message) {
  if (!condition) throw new Error(message)
}
function fields(value, allowed, label) {
  check(value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(key => allowed.includes(key)), 'Unexpected fields or type in ' + label)
}
function count(value, label, min = 0) {
  check(Number.isSafeInteger(value) && value >= min, 'Invalid quantity for ' + label)
  return value
}
export function plan(input) {
  fields(input, ['copies', 'items'], 'plan')
  const copies = count(input.copies, 'copies', 1)
  check(Array.isArray(input.items) && input.items.length > 0, 'Expected nonempty items')
  const seen = new Set()
  const items = input.items.map((row, i) => {
    const label = 'row ' + (i + 1)
    fields(row, ['sku','perBuild','shared','onHand','reserved','incomingFree','pack'], label)
    const {sku, perBuild, shared, onHand, reserved = 0, incomingFree = 0, pack} = row
    check(typeof sku === 'string' && sku.length > 0 && sku.length <= 160 &&
      sku === sku.trim() && !/[\x00-\x1f\x7f]/.test(sku), 'Invalid SKU in ' + label)
    check(!seen.has(sku), 'Duplicate SKU in ' + label + '. Combine demand first.')
    seen.add(sku)
    check((perBuild === undefined) !== (shared === undefined), 'Use either perBuild or shared in ' + label)
    const required = perBuild === undefined ? count(shared, label, 1)
      : count(count(perBuild, label, 1) * copies, label, 1)
    count(reserved, label)
    count(incomingFree, label)
    if (pack !== undefined) count(pack, label, 1)
    if (onHand === undefined) return {sku, required, status: 'unknown_stock'}
    const available = count(onHand, label) - reserved
    check(available >= 0, 'Reserved exceeds onHand in ' + label)
    const missingNow = Math.max(0, required - available)
    const missingAfterDelivery = Math.max(0, missingNow - incomingFree)
    const packs = n => !n ? 0 : pack === undefined ? null : Math.ceil(n / pack)
    return {sku, required, available, missingNow, missingAfterDelivery,
      packsNow: packs(missingNow), packsAfterDelivery: packs(missingAfterDelivery),
      status: !missingNow ? 'ready' : !missingAfterDelivery ? 'await_delivery' : 'short'}
  })
  const unknown = items.some(item => item.status === 'unknown_stock')
  const ready = field => items.some(item => item[field] > 0) ? false : unknown ? null : true
  return {copies, readyNow: ready('missingNow'), readyAfterDelivery: ready('missingAfterDelivery'), items}
}

const demo = {copies:3,items:[
  {sku:'M3-08',perBuild:4,onHand:10,reserved:4,incomingFree:2,pack:5},
  {sku:'HEX-2.5',shared:1,onHand:1}
]}
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    const arg = process.argv[2]
    check(process.argv.length === 3, 'Usage: node plan.mjs --demo | FILE.json | -')
    let input = demo
    if (arg !== '--demo') {
      try { input = JSON.parse(readFileSync(arg === '-' ? 0 : arg, 'utf8')) }
      catch { throw new Error('Expected readable UTF-8 JSON input') }
    }
    console.log(JSON.stringify(plan(input), null, 2))
  } catch (error) {
    console.error(JSON.stringify({error:error.message}))
    process.exitCode = 1
  }
}
