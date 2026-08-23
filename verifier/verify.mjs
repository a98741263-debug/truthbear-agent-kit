#!/usr/bin/env node
// 離線 verifier(零信任自驗):重算 canonical sha256 比對 record_hash。
// 用法:node verify.mjs record.json    或    cat record.json | node verify.mjs
// 兩種紀錄都吃（依欄位自動判別，不用加參數）：
//   GAUGE 訊號紀錄：signal_id, entity, snapshot_date, current, source_ref, source_tier,
//                    standard_ruler, sources[, lifecycle], record_hash
//                    ★交付上的 data_lineage[].hash_core 就是這個形狀，可直接餵進來。
//   死亡紀錄      ：entity_id, observed_at, source_ref, entity_name_asof, lifecycle_state, payload, record_hash
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
// ★正典雜湊：公開套件與本檔【同目錄】發出（sync-public-kit.mjs 的 KIT_FILES）。
//   ⛔ 不可以在本檔重刻一套 core —— 兩份一定會分家，而分家的那一天買家會看到假的 BAD。
import { verifySignalRecordHash } from './signal-hash.js';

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
  // ★訊號紀錄委派給正典：它會自動試 v3→v2→v1，
  //   舊引用（hash 契約修正前發出的）不會被誤判成竄改。
  let computed, match;
  if (r && r.signal_id != null) {
    const v = verifySignalRecordHash(r, r.record_hash);
    match = v.verified === true;
    computed = v.recomputed || (v.tried && v.tried.length ? v.tried[0].recomputed : null);
  } else {
    computed = recordHash(r);
    match = computed === r.record_hash;
  }
  console.log(`${match ? 'OK ' : 'BAD'}  ${r.signal_id || r.symbol || r.record_id || ''}  claimed=${r.record_hash}  computed=${computed}`);
  match ? ok++ : bad++;
}
console.log(`\n${ok} OK / ${bad} BAD  (整合性;時效/來源另見服務 /proof 端點)`);
process.exit(bad ? 1 : 0);
