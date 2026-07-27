#!/usr/bin/env node
// 離線 verifier(零信任自驗):重算 canonical sha256 比對 record_hash。
// 用法:node verify.mjs record.json    或    cat record.json | node verify.mjs
// record.json 需含 core 欄:entity_id, observed_at, source_ref, entity_name_asof, lifecycle_state, payload, record_hash
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

function canonicalize(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canonicalize).join(',') + ']';
  return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonicalize(v[k])).join(',') + '}';
}
function recordHash(o) {
  const core = { entity_id: o.entity_id, observed_at: o.observed_at, source_ref: o.source_ref,
    entity_name_asof: o.entity_name_asof, lifecycle_state: o.lifecycle_state, payload: o.payload ?? null };
  return 'sha256:' + createHash('sha256').update(canonicalize(core)).digest('hex');
}

const src = process.argv[2] ? readFileSync(process.argv[2], 'utf8') : readFileSync(0, 'utf8');
const recs = [].concat(JSON.parse(src));   // 接受單筆或陣列
let ok = 0, bad = 0;
for (const r of recs) {
  const computed = recordHash(r);
  const match = computed === r.record_hash;
  console.log(`${match ? 'OK ' : 'BAD'}  ${r.symbol || r.record_id || ''}  claimed=${r.record_hash}  computed=${computed}`);
  match ? ok++ : bad++;
}
console.log(`\n${ok} OK / ${bad} BAD  (整合性;時效/來源另見服務 /proof 端點)`);
process.exit(bad ? 1 : 0);
