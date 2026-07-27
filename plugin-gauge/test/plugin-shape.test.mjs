import { test } from 'node:test';
import assert from 'node:assert/strict';
import plugin, { gaugePlugin } from '../dist/index.js';

test('plugin loads + core 1.x shape', () => {
  assert.equal(plugin, gaugePlugin);          // default === named
  assert.equal(gaugePlugin.name, 'gauge');
  assert.ok(gaugePlugin.description.length > 20);
  assert.ok(Array.isArray(gaugePlugin.actions));
  assert.equal(gaugePlugin.actions.length, 7); // 6 paid + 1 free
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
