import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gaugePlugin } from '../dist/index.js';

const HELIO = 'https://app.hel.io/pay/truthbear-xyz';
const rtHelioOnly = { getSetting: (k) => (k === 'CRYPTO_CHECKOUT_URL' ? HELIO : null) };
const rtNone = { getSetting: () => null };

test('★雙軌:無 x402 錢包但有 Helio 連結 → 付費 action 可用(validate 真)', async () => {
  for (const name of ['GAUGE_FLOOD_RISK', 'GAUGE_REGION', 'GAUGE_CROP_DROUGHT', 'GAUGE_GRID_STRESS', 'GAUGE_ROUTE_DISRUPTION', 'GAUGE_FILING_CHECK']) {
    const a = gaugePlugin.actions.find(x => x.name === name);
    assert.equal(await a.validate(rtHelioOnly, {}, undefined), true, `${name} 應因 Helio 連結而可用`);
  }
});

test('★雙軌:無錢包 → x402 走不通 → handler 回 Helio pay_url fallback', async () => {
  const flood = gaugePlugin.actions.find(x => x.name === 'GAUGE_FLOOD_RISK');
  let out = null;
  const cb = (r) => { out = r; return Promise.resolve([]); };
  const msg = { content: { text: 'is the Mississippi at St. Louis abnormal? site 07010000' } };
  await flood.handler(rtHelioOnly, msg, undefined, undefined, cb);
  assert.ok(out, 'cb 應被呼叫');
  assert.ok(out.text.includes(HELIO), 'text 應含 Helio pay_url');
  assert.equal(out.content?.pay_url, HELIO, 'content.pay_url');
  assert.equal(out.content?.rail, 'helio-human', 'content.rail 標記人類軌');
});

test('無錢包且無 Helio 連結 → 付費 action validate 偽(維持原行為)', async () => {
  const flood = gaugePlugin.actions.find(x => x.name === 'GAUGE_FLOOD_RISK');
  assert.equal(await flood.validate(rtNone, {}, undefined), false);
});

test('免費 action 不受影響:validate 恆真', async () => {
  const free = gaugePlugin.actions.find(x => x.name === 'GAUGE_RIVER_READING_FREE');
  assert.equal(await free.validate(rtNone, {}, undefined), true);
});
