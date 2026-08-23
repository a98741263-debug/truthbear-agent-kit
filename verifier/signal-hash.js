// ═══ GAUGE signal record_hash — 版本化核心（A 契約）═══
// 修 §12 兩個 🔴。**刻意做成版本化而非就地改**:改 hash 演算法會讓【所有已發出的 record_hash】對不上,
// 買家手上的引用會突然「驗不過」——那比 bug 本身更傷招牌。所以:
//   v1 = 凍結的現況(只用來驗【已發出】的舊 hash,永不再產新的)
//   v2 = 修好的契約(新記錄一律用它)
// /verify 先試 v2 再退 v1,並回報命中哪一版 → 舊引用照樣驗得過,新引用不再漂移。
// 這就是 §15 Citation Object 要求的 supersedes/revision 承接,只是落在 hash 層。
//
// ── v2 修了什麼 ──
// B3（每日漂移）:`lifecycle.lifespan_days` 對 ongoing 實體 = daysBetween(birth_at, 今天),
//   **每天都不一樣**,卻進了 hash core → 同一個「還在營運」的事實,昨天今天算出兩個 record_hash,
//   「可自證」直接破功。修法 = 把【衍生且隨時間變動】的欄位移出 core(payload 照留,只是不進雜湊)。
//   `ongoing` 一併移出:它是 `end_at == null` 的衍生值,留著只是多一條漂移風險、零資訊量。
// B4（跨語言驗不出同一雜湊）:`JSON.stringify` 直出 IEEE-754 → `1e21` 變 `"1e+21"` 指數記號、
//   `0.1+0.2` 變 `"0.30000000000000004"`。其他語言的驗證器未必產出同一字串 → 離線自驗失敗。
//   修法 = **收斂到 citation-object 已上線的 strings-only 正規化器**(不另造輪子):
//   數字先轉確定性十進位字串,再走與 Citation Object 逐字元相同的 canonicalize。
//   → GAUGE record_hash 與 Citation Object 自此同一套正規化規則。
//
// ── v3 修了什麼(2026-07-23·provenance 綁定)──
// 病根:v2 core 只含 {signal_id,entity,snapshot_date,current,source_ref,(lifecycle)} —— **不含出處層級與判讀尺**。
//   於是可以把一筆 T2(可觀察/策展)訊號改標 T1(第一手官方)、抽換判讀用的官方尺子、竄改來源清單,
//   而 record_hash 照樣驗得過 —— 雜湊保護了「數值」卻沒保護「這數值從哪來、憑什麼尺這樣解讀」。
//   對一個賣「可自證 provenance」的產品,這是招牌級破口(情報官的信用全在出處)。
// 修法:v3 core 追加三欄 —— source_tier(來源層級)、standard_ruler(判讀用官方尺)、sources(來源身分)。
//   任何 provenance 篡改自此都會使 canonical 位元改變 → record_hash 對不上 → 驗證失敗。
// ★sources 的漂移防護(嚴格沿用 B3 判準:**衍生 + 隨時間變動**的欄位不進 core):
//   部分工廠 sources[].as_of = new Date().toISOString()(逐次抓取牆鐘時戳)、value = 四捨五入的現值(與 current 重複)。
//   若整包 sources 進 core → 那幾條線每次採集 record_hash 都變 = 重蹈 v2 才修好的 B3「每日漂移」。
//   故 v3 只把 sources 投影成**來源身分**(每個來源保留 {name,weight},丟掉 as_of/value/role);
//   payload 照留全欄,只是不進雜湊。standard_ruler 的衍生欄(band/pct_to_action…)是 current 的函數、
//   current 已在 core、同 snapshot 內不獨立漂 → 整包入 core 安全(驗證端讀 DB 存的同一物件重算,位元一致)。
// 相容:/verify 依序試 v3→v2→v1;修正前發出的 v2/v1 引用照樣驗得過(命中即回 legacy)。JSONB 數字正規化由 canonicalNumber 吸收。
import { createHash } from 'node:crypto';

// ═══ v4（2026-08-23）：把 `lifecycle.basis` 移出 core ═══
//
// 【為什麼】`basis` 是【方法的散文說明】，不是可驗證的事實。它進 core 帶來的可驗證性
//   趨近於零，卻讓那句文案永遠鎖死：2026-08-23 買家方向的實測代理量到
//   `/mcp/server` 的 `$.lifecycle.basis` 是中文（對 AI 買家等於亂碼），
//   而該線的 35,700 列【全部帶著 record_hash】⇒ 就地改值會讓已發出的引用全部驗不過，
//   `quarantine.js:20` 明寫「已發出的 record_hash 是買家引用的錨」。
//
// 【為什麼是加版本而不是就地改】v4 是【純加法】：
//   · 舊引用照樣以 v3/v2/v1 驗得過（verifySignalRecordHash 依序試，命中即回 legacy: true）
//   · 只有本次之後產生的新雜湊用 v4
//   ⇒ 沒有任何一筆已發出的引用因此失效。這是 v3 加 provenance 那次用過的同一條路。
//
// 【判準與 B3 一致】B3 把 lifespan_days/ongoing 移出 core 的理由是「衍生 + 隨時間變動」。
//   `basis` 的理由不同但同族：**它是對方法的描述，不是被描述的事實**，
//   改寫措辭（翻譯、修錯字）不該讓同一個事實產生第二個 record_hash。
//   ★這正是本檔開頭那個教訓的同型：不該進 core 的東西進了 core，代價是雜湊會為了非事實而變動。
// ═══ ★★分段上線【已完成】═══ 2026-08-23
//
// 【為什麼要分段】公開 Agent Kit（github.com/CHANGCHINFU/truthbear-agent-kit）
//   也 vendored 了本檔 —— 那是【買家的離線驗證器】。伺服器若先發 v4 雜湊，
//   買家用舊 Kit 驗會失敗，「可離線自驗」那塊招牌當場跳票。
//   ⇒ 先讓驗證器出去，伺服器才開始發新版。
//
// 【實際執行的兩步，順序不可反】
//   ① 2026-08-23：公開 Kit push 含 v4（commit dfa2689，已由 GitHub API 讀回確認），
//      此時伺服器仍 `HASH_CORE_VERSION = 3` —— 買家只會拿到他驗得懂的東西。
//   ② 2026-08-23：確認 ① 之後才切 `HASH_CORE_VERSION = 4`。
//   ★下次再換版（v5…）照這兩步走，不要合成一步。
//
// 【現在的狀態】發 v4、驗 v4/v3/v2/v1。舊引用一律仍驗得過並標 `legacy: true`。
//
// ★同一天一併處理的一次性資料事：`/mcp/server` 與 `/trust/*` 那批 35,700 列的
//   `lifecycle.basis` 是中文（對 AI 買家等於亂碼）。v4 把 basis 移出 core 之後，
//   由 `scripts/refresh-lifecycle-basis.mjs` 改值並【同時】以 v4 重算回寫 record_hash。
//   ⚠️ 已知且已裁決的代價：那批**已發出的 v3 引用**自此對不上
//   （實據：該批近 30 天只有排程健檢探針碰過、外部成交 $0）。
export const LATEST_CORE_VERSION = 4;           // 已定義的最新 core（可驗）
export const HASH_CORE_VERSION = 4;             // ★已於 2026-08-23 切換（完成條件見下方）
export const SUPPORTED_VERSIONS = [4, 3, 2, 1]; // /verify 的嘗試順序(新的先)

// ── v1:凍結的舊 canonicalize。不得再改動一個字元 —— 它的唯一職責是重現【已發出】的 hash。──
export function canonicalizeV1(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalizeV1).join(',') + ']';
  const keys = Object.keys(value).sort();
  return '{' + keys.map(k => JSON.stringify(k) + ':' + canonicalizeV1(value[k])).join(',') + '}';
}

// ── v2:確定性數字 → 十進位字串 ──
// 目標:任何語言都能產出同一字串。三條規則:
//   ①整數走 BigInt 完整展開 → 永不出現指數記號(JS 在 >=1e21 會切成 1e+21,其他語言未必)
//   ②小數固定 12 位再去尾零 → 同時抹掉 IEEE-754 尾巴(0.1+0.2 與 0.3 視為同值,對量測而言正確)
//   ③②會把極小值(如 1e-15)輾成 0 —— 那會讓兩筆不同的值撞同一個 hash,不可接受。
//     此時**自動提高精度**到 30 位(仍非指數記號、仍確定性),而不是丟錯:
//     採集端每筆記錄都要算 hash,為了一個極小值炸掉整批採集是更糟的失敗模式。
// 只有兩種情況真的丟錯,因為它們無法誠實表示:
//   · NaN/Infinity —— 跨語言無一致表示(舊版 JSON.stringify 會靜默變成 "null",等於發出一個沒人驗得過的引用)
//   · |n| < 1e-30 —— 超出本契約可表示範圍,呼叫端應改以字串攜帶
const FRAC_DIGITS = 12;
const FRAC_DIGITS_SMALL = 30;
export function canonicalNumber(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) {
    throw new Error(`E_NUMBER_NOT_FINITE: 無法雜湊的數值 ${n}(NaN/Infinity 跨語言無一致表示)`);
  }
  if (Number.isInteger(n)) return BigInt(n).toString();
  const trim = (s) => s.replace(/0+$/, '').replace(/\.$/, '');
  let s = trim(n.toFixed(FRAC_DIGITS));
  if (Number(s) === 0) s = trim(n.toFixed(FRAC_DIGITS_SMALL));   // 極小值:提高精度,不讓它變成 0
  if (Number(s) === 0) {
    throw new Error(`E_NUMBER_UNDERFLOW: ${n} 小於 canonical 可表示範圍(${FRAC_DIGITS_SMALL} 位小數),請改以字串攜帶`);
  }
  return s;
}

// 深層轉換:所有數字 → canonical 十進位字串。轉完的物件只剩 string|boolean|null,
// 正好符合 citation-object canonicalize 的「strings-only 鐵律」。
export function stringifyNumbers(v) {
  if (typeof v === 'number') return canonicalNumber(v);
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(stringifyNumbers);
  const out = {};
  for (const k of Object.keys(v)) if (v[k] !== undefined) out[k] = stringifyNumbers(v[k]);
  return out;
}

// v2 canonicalize:與 citation-object/src/canonicalize.mjs【逐字元相同】。
// (該檔對數字直接丟錯;此處先經 stringifyNumbers 轉掉,所以永遠不會踩到那條。)
export function canonicalizeV2(v) {
  if (v === null) return 'null';
  const t = typeof v;
  if (t === 'boolean') return v ? 'true' : 'false';
  if (t === 'string') return JSON.stringify(v.normalize('NFC'));
  if (t === 'number') throw new Error(`E_NUMBER: v2 core 不得殘留數字(應先經 stringifyNumbers)。收到:${v}`);
  if (Array.isArray(v)) return '[' + v.map(canonicalizeV2).join(',') + ']';
  if (t === 'object') {
    const keys = Object.keys(v).filter((k) => v[k] !== undefined).sort();
    return '{' + keys.map((k) => JSON.stringify(k.normalize('NFC')) + ':' + canonicalizeV2(v[k])).join(',') + '}';
  }
  throw new Error(`E_TYPE: 不支援的型別 ${t}`);
}

// ── B3:哪些 lifecycle 欄位不進 core ──
// 判準不是「不重要」,是「**衍生 + 隨時間變動**」:能從 core 內其他欄位重算出來,自己卻會漂。
//   lifespan_days ← daysBetween(birth_at, end_at ?? 今天)   ongoing ← end_at == null
// 兩者都可由留在 core 的 birth_at/end_at 完整還原 → 移出不減損可驗證性,只移除漂移。
export const DERIVED_LIFECYCLE_FIELDS = ['lifespan_days', 'ongoing'];
// ★v4 另外剝 `basis`：它是【對方法的描述】，不是被描述的事實。
//   改寫措辭（翻譯、修錯字）不該讓同一個事實產生第二個 record_hash。見檔頭 v4 說明。
export const DERIVED_LIFECYCLE_FIELDS_V4 = [...DERIVED_LIFECYCLE_FIELDS, 'basis'];

export function stripDerivedLifecycle(lifecycle, version = 2) {
  if (!lifecycle || typeof lifecycle !== 'object' || Array.isArray(lifecycle)) return lifecycle;
  const drop = version >= 4 ? DERIVED_LIFECYCLE_FIELDS_V4 : DERIVED_LIFECYCLE_FIELDS;
  const out = {};
  for (const k of Object.keys(lifecycle)) if (!drop.includes(k)) out[k] = lifecycle[k];
  return out;
}

// ── v3:sources 投影(只綁來源身分,不綁 volatile 欄位)──
// 判準同 B3:as_of=逐次牆鐘時戳(漂)、value=四捨五入現值(與 current 重複且會漂)、role=散文說明(可變)→ 全部踢出 core。
// 保留 {name, weight}=「哪個來源、佔多少權重」,那才是要用雜湊釘死、不容篡改的血緣。payload 全欄照存。
export const VOLATILE_SOURCE_FIELDS = ['as_of', 'value', 'role'];
function stripVolatile(s) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return s;
  const out = {};
  for (const k of Object.keys(s)) if (!VOLATILE_SOURCE_FIELDS.includes(k)) out[k] = s[k];
  return out;
}
export function projectSources(sources) {
  if (sources == null) return null;
  // 陣列:逐元素剝 volatile(現有全部工廠走這條,輸出與舊版位元一致)。
  if (Array.isArray(sources)) return sources.map(stripVolatile);
  // 非陣列物件:也剝 volatile —— 否則若未來有工廠把 sources 給成單一物件,as_of 這類漂移欄位會漏進 core(L1 硬化)。
  return stripVolatile(sources);
}

// ── core 組裝 ──
// v1/v2 的欄位集合相同(signal_id/entity/snapshot_date/current/source_ref + 選配 lifecycle);
// 差別只在 v2 把 lifecycle 的衍生欄位剝掉。
export function signalCore(obs, version = HASH_CORE_VERSION) {
  const core = {
    signal_id: obs.signal_id,
    entity: obs.entity,
    snapshot_date: obs.snapshot_date,
    current: obs.current ?? null,
    source_ref: obs.source_ref ?? null,
  };
  // ★把 version 傳下去：v4 會多剝一個 `basis`（見檔頭）。v1 原樣不動、v2/v3 行為與改動前逐位元相同。
  if (obs.lifecycle) core.lifecycle = version >= 2 ? stripDerivedLifecycle(obs.lifecycle, version) : obs.lifecycle;
  // v3:綁定 provenance(來源層級 + 判讀尺 + 來源身分)。additive —— v1/v2 core 完全不動,舊 hash 位元不變。
  if (version >= 3) {
    core.source_tier = obs.source_tier ?? null;
    core.standard_ruler = obs.standard_ruler ?? null;
    core.sources = projectSources(obs.sources ?? null);
  }
  return core;
}

// canonical 位元組(供離線驗證器/除錯用:想知道到底雜湊了什麼字串就看這個)。
export function canonicalString(obs, version = HASH_CORE_VERSION) {
  const core = signalCore(obs, version);
  return version >= 2 ? canonicalizeV2(stringifyNumbers(core)) : canonicalizeV1(core);
}

export function signalRecordHash(obs, version = HASH_CORE_VERSION) {
  return 'sha256:' + createHash('sha256').update(canonicalString(obs, version)).digest('hex');
}

// 驗證:依序試 v2 → v1,回報命中哪一版。
// 命中 v1 = 這是本次修正【之前】發出的舊引用 → 仍然有效,但呼叫端可據此提示重新取號。
// 任一版本算不出來(例:current 含 NaN)不得讓整個驗證炸掉 → 該版視為不匹配,繼續試下一版。
//
// preferVersion:資料列若存了 hash_core_version 就傳進來,該版先試 → 命中即省下另一次 sha256。
// ★仍然保留「試其他版本」的退路,不是只認 preferVersion —— 存的版本可能因舊資料/遷移而不準,
//   若只認它,一筆好資料會被判成竄改。存的值當【提示】用,不當【裁決】用。
export function verifySignalRecordHash(obs, hash = obs && obs.record_hash, { preferVersion = null } = {}) {
  if (!obs || !hash) return { verified: null, reason: 'no-hash', version: null };
  if (obs.snapshot_date == null || obs.signal_id == null || obs.entity == null) {
    return { verified: null, reason: 'core-fields-incomplete(cannot-verify)', version: null };
  }
  const order = SUPPORTED_VERSIONS.includes(preferVersion)
    ? [preferVersion, ...SUPPORTED_VERSIONS.filter((v) => v !== preferVersion)]
    : SUPPORTED_VERSIONS;
  const tried = [];
  for (const v of order) {
    let recomputed = null;
    try { recomputed = signalRecordHash(obs, v); } catch (e) { tried.push({ version: v, error: e.message }); continue; }
    tried.push({ version: v, recomputed });
    if (recomputed === hash) {
      return {
        verified: true, version: v, recomputed,
        legacy: v < HASH_CORE_VERSION,
        reason: v < HASH_CORE_VERSION ? `legacy-hash-core-v${v}(本引用於 hash 契約修正前發出,仍有效)` : 'ok',
      };
    }
  }
  return { verified: false, version: null, reason: 'hash-mismatch(所有支援版本皆不符)', tried };
}
