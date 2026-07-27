import { test } from 'node:test';
import assert from 'node:assert/strict';
import plugin, { gaugePlugin } from '../dist/index.js';

test('plugin loads + core 1.x shape', () => {
  assert.equal(plugin, gaugePlugin);          // default === named
  assert.equal(gaugePlugin.name, 'gauge');
  assert.ok(gaugePlugin.description.length > 20);
  assert.ok(Array.isArray(gaugePlugin.actions));
  // ★v0.8.0：新增三個【免費】action（tool contract / catalog+dims / falsifiability）。
  //   只斷言數量會讓「加了 action 卻沒接進 actions[]」這種死碼溜過去 —— 同時釘住名單。
  const names = gaugePlugin.actions.map(a => a.name).sort();
  assert.deepEqual(names, [
    'GAUGE_CATALOG', 'GAUGE_CROP_DROUGHT', 'GAUGE_FALSIFIABILITY', 'GAUGE_FILING_CHECK',
    'GAUGE_FLOOD_RISK', 'GAUGE_GRID_STRESS', 'GAUGE_REGION', 'GAUGE_RIVER_READING_FREE',
    'GAUGE_ROUTE_DISRUPTION', 'GAUGE_TOOL_CONTRACT',
  ], '★action 名單與預期不符（新增/移除 action 時請一起更新本清單）');
  assert.equal(gaugePlugin.actions.length, 10); // 6 paid + 4 free
});

test('每個 action 符合 1.x Action 介面', () => {
  for (const a of gaugePlugin.actions) {
    assert.equal(typeof a.name, 'string', 'name');
    assert.equal(typeof a.description, 'string', 'description');
    assert.equal(typeof a.validate, 'function', `${a.name}.validate`);
    assert.equal(typeof a.handler, 'function', `${a.name}.handler`);
    assert.ok(Array.isArray(a.examples), `${a.name}.examples`);
  }
});

test('★1.x 遷移:examples 用 name(非 user)+ actions[](非 action)', () => {
  for (const a of gaugePlugin.actions) {
    for (const convo of a.examples) {
      for (const ex of convo) {
        // ActionExample.name(0.x 是 user)
        assert.equal(typeof ex.name, 'string', `${a.name} example.name`);
        assert.ok(!('user' in ex), `${a.name} 殘留 0.x user 欄位`);
        // Content.actions[](0.x 是 action:string)
        if (ex.content && 'actions' in ex.content) {
          assert.ok(Array.isArray(ex.content.actions), `${a.name} content.actions 需陣列`);
        }
        assert.ok(!(ex.content && 'action' in ex.content), `${a.name} 殘留 0.x content.action 欄位`);
      }
    }
  }
});

test('免費 action validate 恆真;付費 action 無錢包時 validate 偽', async () => {
  const free = gaugePlugin.actions.find(a => a.name === 'GAUGE_RIVER_READING_FREE');
  assert.equal(await free.validate({}, {}, undefined), true);
  const paid = gaugePlugin.actions.find(a => a.name === 'GAUGE_FLOOD_RISK');
  // 無 EVM_PRIVATE_KEY 設定 → wallet(null) → validate false
  const rtNoKey = { getSetting: () => null };
  assert.equal(await paid.validate(rtNoKey, {}, undefined), false);
});
