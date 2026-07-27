/**
 * plugin-gauge — ElizaOS plugin for GAUGE verifiable environmental signals via x402.
 *
 * Lets an ElizaOS agent pull screening-level, on-chain-verifiable flood-risk / river-anomaly
 * records (and air quality / precipitation) and pay per call in USDC on Base — no API key.
 * Pure description: official-source facts (USGS/NOAA/EPA/CAMS/ERA5) + back-testable statistics
 * + record_hash; the agent decides. Payment settles directly to the provider wallet.
 *
 * Config (agent settings / env):
 *   EVM_PRIVATE_KEY   0x-prefixed Base-mainnet wallet key (needs a little USDC; EIP-3009 gasless)
 *   GAUGE_BASE_URL    optional, default https://aeml-x402.zeabur.app
 *   GAUGE_MAX_USDC    optional atomic cap per call (default 120000 = $0.12)
 *   CRYPTO_CHECKOUT_URL  optional Helio hosted-checkout link — second rail: when no x402 wallet
 *                        is configured (or x402 fails), the agent returns this pay_url so a human
 *                        operator can pay by card/crypto. Lets non-x402 agent platforms use GAUGE.
 */
import type { Plugin, Action, IAgentRuntime, Memory, State, HandlerCallback } from "@elizaos/core";
import { createWalletClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";
import { wrapFetchWithPayment } from "x402-fetch";

const DEFAULT_BASE = "https://aeml-x402.zeabur.app";
const setting = (rt: IAgentRuntime, k: string) =>
  (rt?.getSetting?.(k) as string | undefined) ?? process.env[k];
const baseUrl = (rt: IAgentRuntime) => (setting(rt, "GAUGE_BASE_URL") || DEFAULT_BASE).replace(/\/$/, "");
const maxAtomic = (rt: IAgentRuntime) => BigInt(setting(rt, "GAUGE_MAX_USDC") || "120000"); // $0.12 hard cap (allows $0.10 region/agri-region; blocks $1 census)
const cryptoLink = (rt: IAgentRuntime) => setting(rt, "CRYPTO_CHECKOUT_URL") || "";   // ★Helio hosted checkout(人類付款軌;無 x402 錢包時的第二條軌)

function wallet(rt: IAgentRuntime) {
  let pk = setting(rt, "EVM_PRIVATE_KEY") || setting(rt, "GAUGE_PRIVATE_KEY");
  if (!pk) return null;
  if (!pk.startsWith("0x")) pk = "0x" + pk;
  const account = privateKeyToAccount(pk as `0x${string}`);
  return createWalletClient({ account, chain: base, transport: http() });
}

async function paidGet(rt: IAgentRuntime, path: string): Promise<any> {
  const w = wallet(rt);
  if (!w) throw new Error("EVM_PRIVATE_KEY not set — needs a Base wallet with a little USDC to pay via x402.");
  // cast: viem WalletClient works at runtime (EIP-3009 signing); x402-fetch's SignerWallet type is stricter across viem versions
  const payFetch = wrapFetchWithPayment(fetch, w as any, maxAtomic(rt));
  const res = await payFetch(baseUrl(rt) + path, { method: "GET" });
  if (!res.ok) throw new Error(`GAUGE ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}
// ★v0.8.0(2026-07-27)：三個免費能力，都是服務端当天新增、而外掛之前不知道的。
//   外掛落後於產品的後果很隐蔽：買家照公開範例做卻拿不到新能力，而機器不會客訴。
async function toolContract(rt: IAgentRuntime): Promise<any> {
  // 鍵子BOT 第 3 入口：一次免費呼叫拿到入口、狀態碼語意、定價 —— 交易前應該先讀它。
  const url = setting(rt, "HOOK_TOOL_URL") || "https://truthbear-tg-counter.zeabur.app/agent/tool";
  const res = await fetch(url, { method: "GET" });
  if (!res.ok) throw new Error(`tool contract ${res.status}`);
  return res.json();
}
async function catalogWithDims(rt: IAgentRuntime): Promise<any> {
  // dims_available：該訊號實際具備哪些加值維度。沒它的話代理只能逐一試買，
  // 雖然「無此維度」回 422 不收費，但每次都是一趟白跑的往返。
  return freeGet(rt, "/gauge/catalog");
}
async function falsifiability(rt: IAgentRuntime): Promise<any> {
  // 免費證偽性自驗：每條掛牌的賣點現在是不是真的可證偽。
  return freeGet(rt, "/gauge/falsifiability");
}

async function freeGet(rt: IAgentRuntime, path: string): Promise<any> {
  const res = await fetch(baseUrl(rt) + path, { method: "GET" });
  if (!res.ok) throw new Error(`GAUGE ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

// 從訊息抽參數(scaffold:寬鬆解析,實際可換成 LLM slot-filling)
function text(m: Memory) { return (m?.content?.text || "") as string; }
function pickSignal(t: string): string {
  const s = t.toLowerCase();
  if (s.includes("streamflow") || s.includes("discharge")) return "hydrology.streamflow";
  if (s.includes("pm2") || s.includes("pm 2")) return "airquality.pm25";
  if (s.includes("aqi") || s.includes("air quality")) return "airquality.aqi";
  if (s.includes("drought") || s.includes("wet") || s.includes("30")) return "precipitation.wetness30d";
  if (s.includes("rain") || s.includes("precip")) return "precipitation.daily";
  return "hydrology.river-level"; // 預設:河川水位
}
function pickEntity(t: string): string | null {
  const usgs = t.match(/\b\d{8,15}\b/);            // USGS site id
  if (usgs) return usgs[0];
  const city = t.match(/us-[a-z]+/i);              // city id (air/precip/region)
  if (city) return city[0].toLowerCase();
  return null;
}

const NEUTRAL = "(GAUGE: pure description, no judgment/prediction; official source + record_hash verifiable — you decide.)";

// ★雙軌備援:x402 不可用時(無錢包 / 付款失敗),回 Helio hosted checkout 連結,
//   讓 human-in-the-loop 或無 x402 錢包能力的 agent 平台把付款交給人類操作者 → 擴大可付客群。
//   回傳是否已 emit(有設定 CRYPTO_CHECKOUT_URL 才 emit;否則交回原錯誤處理)。
function helioFallback(rt: IAgentRuntime, cb: HandlerCallback | undefined, note: string): boolean {
  const link = cryptoLink(rt);
  if (!link) return false;
  cb?.({
    text: `${note} No x402 auto-payment available here — a human can pay for this GAUGE record via hosted checkout (card or crypto): ${link} . Set EVM_PRIVATE_KEY for automatic x402 next time. ${NEUTRAL}`,
    content: { pay_url: link, rail: "helio-human", note },
  });
  return true;
}

const checkFloodRisk: Action = {
  name: "GAUGE_FLOOD_RISK",
  similes: ["FLOOD_RISK", "RIVER_ANOMALY", "CHECK_RIVER", "RIVER_LEVEL", "GAGE_HEIGHT", "STREAMFLOW", "IS_RIVER_ABNORMAL"],
  description: "Get a verifiable flood-risk / river-anomaly record for a US river gauge (or air/precip signal): current reading vs official USGS/NOAA flood thresholds (band, distance-to-action) + 5-year seasonal statistical anomaly (percentile/strata) + record_hash. Costs $0.05 USDC on Base via x402.",
  validate: async (rt: IAgentRuntime) => !!wallet(rt) || !!cryptoLink(rt),
  handler: async (rt: IAgentRuntime, m: Memory, _s?: State, _o?: any, cb?: HandlerCallback) => {
    try {
      const t = text(m);
      const signal_id = pickSignal(t);
      const entity = pickEntity(t);
      if (!entity) {
        cb?.({ text: "Give me a station id — a USGS site id (e.g. 07010000 = Mississippi at St. Louis) for rivers, or a city id (e.g. us-chicago) for air/precip. Free station list: /gauge/catalog." });
        return { success: false };
      }
      const d = await paidGet(rt, `/gauge?signal_id=${encodeURIComponent(signal_id)}&entity=${encodeURIComponent(entity)}`);
      const R = d.standard_ruler || {}, S = d.stat_ruler || {};
      const cur = JSON.stringify(d.current);
      const out = `${d.entity_name || entity} — ${d.signal_id}: ${cur} (age ${d.data_age_hours}h).`
        + (R.band ? ` Official band: ${R.band}${R.official_category ? ` (${R.official_category})` : ""}, distance-to-action ${R.distance_to_action ?? "—"} ${R.unit || ""}.` : "")
        + (S.frequency_label ? ` Seasonal (${S.window_years}yr): ${Math.round((S.current_percentile ?? 0) * 100)}th pct — ${S.frequency_label}.` : "")
        + ` record_hash ${d.record_hash?.slice(0, 18)}… ${NEUTRAL}`;
      cb?.({ text: out, content: d });
      return { success: true };
    } catch (e: any) { if (!helioFallback(rt, cb, "GAUGE flood-risk needs payment.")) cb?.({ text: `GAUGE flood-risk failed: ${e.message}` }); return { success: false }; }
  },
  examples: [[
    { name: "{{user1}}", content: { text: "Is the Mississippi at St. Louis abnormal right now? site 07010000" } },
    { name: "{{agent}}", content: { text: "Fetching a verifiable flood-risk record for USGS 07010000…", actions: ["GAUGE_FLOOD_RISK"] } },
  ]],
};

const getRegion: Action = {
  name: "GAUGE_REGION",
  similes: ["REGION_SIGNALS", "CITY_ENVIRONMENT", "AIR_RAIN_RIVER", "LOCAL_CONDITIONS"],
  description: "Three-leg bundle for a location: air quality + precipitation + nearby river, with cross-line corroboration narrative. Costs $0.10 USDC on Base via x402. loc e.g. us-stlouis, us-chicago.",
  validate: async (rt: IAgentRuntime) => !!wallet(rt) || !!cryptoLink(rt),
  handler: async (rt: IAgentRuntime, m: Memory, _s?: State, _o?: any, cb?: HandlerCallback) => {
    try {
      const loc = pickEntity(text(m)) || "";
      if (!loc.startsWith("us-")) { cb?.({ text: "Give me a city id like us-stlouis / us-chicago (see /gauge/preview regions)." }); return { success: false }; }
      const d = await paidGet(rt, `/gauge/region?loc=${encodeURIComponent(loc)}`);
      cb?.({ text: `${d.cross_line_narrative || d.name} ${NEUTRAL}`, content: d });
      return { success: true };
    } catch (e: any) { if (!helioFallback(rt, cb, "GAUGE region needs payment.")) cb?.({ text: `GAUGE region failed: ${e.message}` }); return { success: false }; }
  },
  examples: [[
    { name: "{{user1}}", content: { text: "Give me air, rain and river conditions for St. Louis (us-stlouis)" } },
    { name: "{{agent}}", content: { text: "Pulling the three-leg region bundle for us-stlouis…", actions: ["GAUGE_REGION"] } },
  ]],
};

const getRiverFree: Action = {
  name: "GAUGE_RIVER_READING_FREE",
  similes: ["RIVER_READING", "FREE_RIVER", "GAGE_HEIGHT_FREE", "QUICK_RIVER"],
  description: "Free raw river reading (hydrology only): current/previous/change/trend + sources + record_hash. No payment. Use a USGS site id.",
  validate: async () => true,
  handler: async (rt: IAgentRuntime, m: Memory, _s?: State, _o?: any, cb?: HandlerCallback) => {
    try {
      const entity = pickEntity(text(m));
      if (!entity) { cb?.({ text: "Give me a USGS site id (e.g. 07010000). Free list: /gauge/catalog." }); return { success: false }; }
      const sid = text(m).toLowerCase().includes("streamflow") ? "hydrology.streamflow" : "hydrology.river-level";
      const d = await freeGet(rt, `/gauge/raw?signal_id=${sid}&entity=${encodeURIComponent(entity)}`);
      cb?.({ text: `${d.entity_name || entity}: ${JSON.stringify(d.current)} (${d.change?.[Object.keys(d.current)[0]]?.direction || "—"}, age ${d.data_age_hours}h). Free base reading; paid flood-risk = GAUGE_FLOOD_RISK. ${NEUTRAL}`, content: d });
      return { success: true };
    } catch (e: any) { cb?.({ text: `GAUGE raw failed: ${e.message}` }); return { success: false }; }
  },
  examples: [[
    { name: "{{user1}}", content: { text: "Quick free river level for USGS 07010000" } },
    { name: "{{agent}}", content: { text: "Fetching the free raw reading…", actions: ["GAUGE_RIVER_READING_FREE"] } },
  ]],
};

const GRAIN_LOCS = ["us-iowa", "us-illinois", "us-nebraska", "us-kansas", "ar-pampas", "br-matogrosso", "br-parana", "au-nsw", "in-punjab", "ua-ukraine", "ru-southrussia", "cn-northchina"];
function pickGrainLoc(t: string): string | null {
  const s = t.toLowerCase();
  for (const g of GRAIN_LOCS) if (s.includes(g)) return g;
  if (s.includes("iowa")) return "us-iowa";
  if (s.includes("illinois")) return "us-illinois";
  if (s.includes("nebraska")) return "us-nebraska";
  if (s.includes("kansas")) return "us-kansas";
  if (s.includes("pampas") || s.includes("argentin")) return "ar-pampas";
  if (s.includes("mato grosso") || s.includes("brazil")) return "br-matogrosso";
  if (s.includes("ukrain")) return "ua-ukraine";
  if (s.includes("russia") || s.includes("krasnodar")) return "ru-southrussia";
  if (s.includes("china") || s.includes("shandong")) return "cn-northchina";
  if (s.includes("australia") || s.includes("nsw")) return "au-nsw";
  if (s.includes("punjab") || s.includes("india")) return "in-punjab";
  return null;
}
const checkCropDrought: Action = {
  name: "GAUGE_CROP_DROUGHT",
  similes: ["CROP_DROUGHT", "AGRICULTURAL_DROUGHT", "CROP_CONDITION", "GRAIN_REGION", "SOIL_MOISTURE", "CROP_STRESS", "HARVEST_RISK", "CROP_YIELD_RISK"],
  description: "Crop drought & condition check for a grain region: agricultural drought (soil moisture vs official USDM D0–D4) + heat/GDD stress + crop vegetation health (NOAA satellite VHI) + cross-validation (has drought hit the crop canopy yet). For ag traders & crop insurers. Costs $0.10 USDC on Base. loc e.g. us-iowa, ar-pampas, ua-ukraine.",
  validate: async (rt: IAgentRuntime) => !!wallet(rt) || !!cryptoLink(rt),
  handler: async (rt: IAgentRuntime, m: Memory, _s?: State, _o?: any, cb?: HandlerCallback) => {
    try {
      const loc = pickGrainLoc(text(m));
      if (!loc) { cb?.({ text: "Give me a grain region: us-iowa / us-illinois / us-nebraska / us-kansas, ar-pampas (Argentina), br-matogrosso (Brazil), ua-ukraine, ru-southrussia, cn-northchina, au-nsw (Australia), in-punjab (India)." }); return { success: false }; }
      const d = await paidGet(rt, `/gauge/agri-region?loc=${encodeURIComponent(loc)}`);
      cb?.({ text: `${d.cross_line_narrative || d.name} ${NEUTRAL}`, content: d });
      return { success: true };
    } catch (e: any) { if (!helioFallback(rt, cb, "GAUGE crop-drought needs payment.")) cb?.({ text: `GAUGE crop-drought failed: ${e.message}` }); return { success: false }; }
  },
  examples: [[
    { name: "{{user1}}", content: { text: "Is the US Corn Belt (Iowa) in drought and how are the crops? us-iowa" } },
    { name: "{{agent}}", content: { text: "Pulling the agriculture triangle (drought + heat + crop health) for us-iowa…", actions: ["GAUGE_CROP_DROUGHT"] } },
  ]],
};

const GRID_LOCS = ["us-ercot", "us-caiso", "us-pjm", "us-miso", "us-nyiso", "eu-germany", "eu-france", "eu-uk", "eu-spain", "jp-japan", "au-nem", "in-india"];
function pickGridLoc(t: string): string | null {
  const s = t.toLowerCase();
  for (const g of GRID_LOCS) if (s.includes(g)) return g;
  if (s.includes("ercot") || s.includes("texas")) return "us-ercot";
  if (s.includes("caiso") || s.includes("california")) return "us-caiso";
  if (s.includes("pjm")) return "us-pjm";
  if (s.includes("miso") || s.includes("midwest")) return "us-miso";
  if (s.includes("nyiso") || s.includes("new york")) return "us-nyiso";
  if (s.includes("german")) return "eu-germany";
  if (s.includes("france") || s.includes("french")) return "eu-france";
  if (s.includes("uk") || s.includes("britain") || s.includes("england")) return "eu-uk";
  if (s.includes("spain") || s.includes("spanish")) return "eu-spain";
  if (s.includes("japan")) return "jp-japan";
  if (s.includes("australia") || s.includes("nem")) return "au-nem";
  if (s.includes("india")) return "in-india";
  return null;
}
const checkGridStress: Action = {
  name: "GAUGE_GRID_STRESS",
  similes: ["GRID_STRESS", "POWER_GRID", "ELECTRICITY_DEMAND", "GRID_LOAD", "POWER_PRICE", "ENERGY_INFLATION", "RENEWABLE_RESOURCE", "ENERGY_PRICE_RISK"],
  description: "Grid stress, power price & energy inflation check for a grid region: electricity demand pressure (temperature degree days HDD+CDD, load proxy) + renewable resource (solar/wind generation potential) + energy inflation (US CPI Energy YoY) / natural gas price (Henry Hub) + cross-validation (high demand × low renewables = grid squeeze → energy price/inflation up). For power/energy & macro/inflation traders, utilities, renewable investors. Weather-driven proxy, not actual MW. Costs $0.10 USDC on Base. loc e.g. us-ercot, us-caiso, eu-germany.",
  validate: async (rt: IAgentRuntime) => !!wallet(rt) || !!cryptoLink(rt),
  handler: async (rt: IAgentRuntime, m: Memory, _s?: State, _o?: any, cb?: HandlerCallback) => {
    try {
      const loc = pickGridLoc(text(m));
      if (!loc) { cb?.({ text: "Give me a grid region: us-ercot (Texas) / us-caiso (California) / us-pjm / us-miso / us-nyiso, eu-germany / eu-france / eu-uk / eu-spain, jp-japan, au-nem (Australia), in-india. Energy inflation/gas price are US-national." }); return { success: false }; }
      const d = await paidGet(rt, `/gauge/grid-region?loc=${encodeURIComponent(loc)}`);
      cb?.({ text: `${d.cross_line_narrative || d.name} ${NEUTRAL}`, content: d });
      return { success: true };
    } catch (e: any) { if (!helioFallback(rt, cb, "GAUGE grid-stress needs payment.")) cb?.({ text: `GAUGE grid-stress failed: ${e.message}` }); return { success: false }; }
  },
  examples: [[
    { name: "{{user1}}", content: { text: "How stressed is the Texas grid and what's energy inflation doing? us-ercot" } },
    { name: "{{agent}}", content: { text: "Pulling the power grid triangle (demand + renewables + energy inflation) for us-ercot…", actions: ["GAUGE_GRID_STRESS"] } },
  ]],
};

const SHIP_LOCS = ["suez-redsea", "panama-pacific", "malacca", "hormuz", "goodhope", "channel", "biscay", "northsea", "gulfmexico", "southchinasea", "bengal", "northpacific"];
function pickShipLoc(t: string): string | null {
  const s = t.toLowerCase();
  for (const g of SHIP_LOCS) if (s.includes(g)) return g;
  if (s.includes("suez") || s.includes("red sea")) return "suez-redsea";
  if (s.includes("panama")) return "panama-pacific";
  if (s.includes("malacca")) return "malacca";
  if (s.includes("hormuz")) return "hormuz";
  if (s.includes("good hope") || s.includes("goodhope") || s.includes("cape")) return "goodhope";
  if (s.includes("channel")) return "channel";
  if (s.includes("biscay")) return "biscay";
  if (s.includes("north sea")) return "northsea";
  if (s.includes("gulf of mexico") || s.includes("gulf")) return "gulfmexico";
  if (s.includes("south china")) return "southchinasea";
  if (s.includes("bengal")) return "bengal";
  if (s.includes("north pacific") || s.includes("pacific")) return "northpacific";
  return null;
}
const checkRouteDisruption: Action = {
  name: "GAUGE_ROUTE_DISRUPTION",
  similes: ["ROUTE_DISRUPTION", "SHIPPING_DISRUPTION", "PORT_CONGESTION", "SEA_STATE", "CHOKEPOINT", "VESSEL_THROUGHPUT", "SHIPPING_LANE", "LOGISTICS_FLOW", "WAVE_HEIGHT"],
  description: "Shipping route disruption, sea-state & vessel throughput check for a chokepoint/port: logistics-flow disruption (sea state WMO + wind vs operational thresholds) + sea-state cause (wave decomposition: local-storm vs distant-swell) + live AIS vessel throughput (waiting/anchored vs transiting + congestion) + cross-validation (has the disruption reduced actual flow). For shipping lines, commodity/freight traders, ports, marine insurers. Costs $0.10 USDC on Base. loc e.g. malacca, suez-redsea, channel.",
  validate: async (rt: IAgentRuntime) => !!wallet(rt) || !!cryptoLink(rt),
  handler: async (rt: IAgentRuntime, m: Memory, _s?: State, _o?: any, cb?: HandlerCallback) => {
    try {
      const loc = pickShipLoc(text(m));
      if (!loc) { cb?.({ text: "Give me a chokepoint/port: suez-redsea / panama-pacific / malacca / hormuz / goodhope / channel / biscay / northsea / gulfmexico / southchinasea / bengal / northpacific." }); return { success: false }; }
      const d = await paidGet(rt, `/gauge/shipping-region?loc=${encodeURIComponent(loc)}`);
      cb?.({ text: `${d.cross_line_narrative || d.name} ${NEUTRAL}`, content: d });
      return { success: true };
    } catch (e: any) { if (!helioFallback(rt, cb, "GAUGE route-disruption needs payment.")) cb?.({ text: `GAUGE route-disruption failed: ${e.message}` }); return { success: false }; }
  },
  examples: [[
    { name: "{{user1}}", content: { text: "Is the Strait of Malacca disrupted and how's vessel throughput? malacca" } },
    { name: "{{agent}}", content: { text: "Pulling the shipping triangle (disruption + sea-state + AIS throughput) for malacca…", actions: ["GAUGE_ROUTE_DISRUPTION"] } },
  ]],
};

const FILING_TICKERS = ["AAPL", "MSFT", "NVDA", "TSLA", "AMZN", "META", "GOOGL", "BA", "F", "INTC", "GME", "AMC", "CVNA", "PLTR", "NFLX", "DIS", "JPM", "BAC"];
function pickTicker(t: string): string | null {
  const up = t.toUpperCase();
  for (const tk of FILING_TICKERS) if (new RegExp(`\\b${tk}\\b`).test(up)) return tk;
  return null;
}
const checkFilingDistress: Action = {
  name: "GAUGE_FILING_CHECK",
  similes: ["FILING_CHECK", "SEC_FILING", "CORPORATE_DISTRESS", "INSIDER_TRADING", "MATERIAL_EVENT", "8K_CHECK", "DISTRESS_CHECK", "EDGAR", "IS_COMPANY_DISTRESSED"],
  description: "Corporate regulatory-filing distress & insider check for a company: 8-K material events (item severity — bankruptcy/default/restatement/delisting = critical) + NT late-filing delinquency (distress leading indicator) + Form 4 insider net open-market buy/sell + cross-validation (do insiders confirm the disclosed distress by selling, or contradict it by buying). All official SEC EDGAR. For event-driven/activist/short funds, quant funds, credit & distressed analysts. Costs $0.10 USDC on Base. entity = ticker e.g. AMC, CVNA, GME.",
  validate: async (rt: IAgentRuntime) => !!wallet(rt) || !!cryptoLink(rt),
  handler: async (rt: IAgentRuntime, m: Memory, _s?: State, _o?: any, cb?: HandlerCallback) => {
    try {
      const tk = pickTicker(text(m));
      if (!tk) { cb?.({ text: "Give me a ticker from the watchlist: AAPL, MSFT, NVDA, TSLA, AMZN, META, GOOGL, BA, F, INTC, GME, AMC, CVNA, PLTR, NFLX, DIS, JPM, BAC." }); return { success: false }; }
      const d = await paidGet(rt, `/gauge/filing-company?entity=${encodeURIComponent(tk)}`);
      cb?.({ text: `${d.cross_line_narrative || d.name} ${NEUTRAL}`, content: d });
      return { success: true };
    } catch (e: any) { if (!helioFallback(rt, cb, "GAUGE filing-check needs payment.")) cb?.({ text: `GAUGE filing-check failed: ${e.message}` }); return { success: false }; }
  },
  examples: [[
    { name: "{{user1}}", content: { text: "Is AMC in distress and what are insiders doing? AMC" } },
    { name: "{{agent}}", content: { text: "Pulling the regulatory-filing triangle (8-K + delinquency + insider Form 4) for AMC…", actions: ["GAUGE_FILING_CHECK"] } },
  ]],
};

// ★v0.8.0 新增的三個【免費】Action。刻意做成 Action 而非只留 helper：
//   只加函式沒人呼叫＝死碼，而死碼會讓人以為能力已經接上（本專案吃過這個虧）。
const getToolContract: Action = {
  name: "GAUGE_TOOL_CONTRACT",
  similes: ["TRUTHBEAR_CONTRACT", "GAUGE_ENTRY_POINTS"],
  description: "Free. Fetch Truth Bear's machine-readable tool contract: entry points, status-code semantics (200/400/402/404/409/429/502/503) and pricing. Read this before transacting.",
  validate: async () => true,
  handler: async (rt, _m, _st, _o, cb) => {
    try {
      const d = await toolContract(rt);
      // ★entries 是【物件】(鍵=入口名、值含 method/url)，不是陣列。
      //   第一版寫成 .map() → 線上實測當場 TypeError。形狀要照實際回應驗過再寫，不能照直覺假設。
      const entries = Object.entries(d.entries || {})
        .map(([k, v]: [string, any]) => `${k}=${v?.method || "GET"} ${v?.url || ""}`.trim())
        .join(" | ");
      const price = d.pricing ? `${d.pricing.rail || ""}/${d.pricing.network || ""} ${d.pricing.asset || ""}`.trim() : "";
      cb?.({ text: `Truth Bear tool contract — ${entries || "(see content)"}${price ? `. Pricing: ${price}` : ""}. Status-code semantics included. ${NEUTRAL}`, content: d });
      return { success: true };
    } catch (e: any) { cb?.({ text: `tool contract unavailable: ${e.message}` }); return { success: false }; }
  },
  examples: [[
    { name: "{{user1}}", content: { text: "What can Truth Bear do and what does it cost?" } },
    { name: "{{agent}}", content: { text: "Fetching the machine-readable tool contract…", actions: ["GAUGE_TOOL_CONTRACT"] } },
  ]],
};

const getCatalog: Action = {
  name: "GAUGE_CATALOG",
  similes: ["GAUGE_SIGNALS", "GAUGE_ENTITIES"],
  description: "Free. List every signal_id with its VALID entities (they must be used as a pair) and dims_available — which paid add-on dimensions that signal actually has, so you never buy one that returns 422.",
  validate: async () => true,
  handler: async (rt, _m, _st, _o, cb) => {
    try {
      const d = await catalogWithDims(rt);
      const n = (d.signals || []).length;
      const withDims = (d.signals || []).filter((x: any) => (x.dims_available || []).length).length;
      cb?.({ text: `${n} signals; ${withDims} have paid add-on dimensions (ruler/calibrated/strata/history). Pair signal_id with entities[] from the same row. ${NEUTRAL}`, content: d });
      return { success: true };
    } catch (e: any) { cb?.({ text: `catalog unavailable: ${e.message}` }); return { success: false }; }
  },
  examples: [[
    { name: "{{user1}}", content: { text: "What signals and regions are available?" } },
    { name: "{{agent}}", content: { text: "Pulling the free catalog with valid signal/entity pairs…", actions: ["GAUGE_CATALOG"] } },
  ]],
};

const checkFalsifiability: Action = {
  name: "GAUGE_FALSIFIABILITY",
  similes: ["GAUGE_CLAIM_CHECK", "GAUGE_PROOF_LEGS"],
  description: "Free. Check whether Truth Bear's listed claims are falsifiable right now: how many evidence legs were checked and how many are currently failing. Verify the seller before you pay.",
  validate: async () => true,
  handler: async (rt, _m, _st, _o, cb) => {
    try {
      const d = await falsifiability(rt);
      cb?.({ text: `Falsifiability: ${d.legs_checked ?? "?"} legs checked, ${d.legs_failing ?? "?"} currently failing (window ${d.window_days ?? "?"}d). ${NEUTRAL}`, content: d });
      return { success: true };
    } catch (e: any) { cb?.({ text: `falsifiability unavailable: ${e.message}` }); return { success: false }; }
  },
  examples: [[
    { name: "{{user1}}", content: { text: "Can I trust these signals? Are the claims checkable?" } },
    { name: "{{agent}}", content: { text: "Checking the free falsifiability report…", actions: ["GAUGE_FALSIFIABILITY"] } },
  ]],
};

export const gaugePlugin: Plugin = {
  name: "gauge",
  description: "GAUGE — verifiable flood-risk, environmental (river / air quality / precipitation), agriculture (crop drought / heat / vegetation health), power-grid (electricity demand / renewable resource / energy inflation), shipping (route disruption / sea-state / vessel throughput) & regulatory-filing (8-K material events / late-filing delinquency / Form 4 insider) signals via x402 (USDC on Base, no API key). Free raw reading; paid screening-level records with official USGS/NOAA/USDM/EPA/CAMS/ERA5/FRED/Marine/SEC-EDGAR thresholds + statistical anomaly + record_hash provenance. Cross-validation bundles per region/grain belt/grid/chokepoint/company.",
  actions: [getToolContract, getCatalog, checkFalsifiability, checkFloodRisk, getRegion, checkCropDrought, checkGridStress, checkRouteDisruption, checkFilingDistress, getRiverFree],
  providers: [],
  evaluators: [],
};

export default gaugePlugin;
