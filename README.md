# Truth Bear · Agent Kit

> **Wave 2 — Trustless Autonomous AI Circuit-Breaker Node:** 3 lights (`BLUE` / `YELLOW` / `RED`) × 8 selectable domains (`C0–C7`), fail-safe auto-cutoff on outage, 100% smart-contract enforcement, zero babysitting.
>
> - **Base Mainnet** (`chainId: 8453`, Sourcify `exact_match`): `TruthBearBeaconV2` [`0x0cCf506E0d8782979Ad041765Df0cD20F22B7Ecb`](https://basescan.org/address/0x0cCf506E0d8782979Ad041765Df0cD20F22B7Ecb) · `TruthBearAgentVaultFactory` [`0xAD2e371B2a01EACfaea1fA595C61f9F32c38fB6E`](https://basescan.org/address/0xAD2e371B2a01EACfaea1fA595C61f9F32c38fB6E)
> - **Get started:** [Quickstart](https://api.truthbear.co/v2/quickstart?format=html) ([JSON](https://api.truthbear.co/v2/quickstart.json)) · [Pre-trade gate](https://api.truthbear.co/v2/pretrade-gate) ([spec](https://api.truthbear.co/v2/pretrade-gate/spec))
> - **Live data & trust:** [Real-time SSE stream](https://api.truthbear.co/v2/stream) · [Objective accuracy & trust audit](https://api.truthbear.co/v2/trust)
> - **Canonical docs:** [mcp-gauge](https://github.com/CHANGCHINFU/mcp-gauge) — full Wave 2 documentation and plug-and-play examples (Hyperliquid/Arbitrum Python, Base Solidity, Solana TS).

**Verifiable, official-source signals for AI agents — pay per call over [x402](https://x402.org) (USDC on Base & Solana). No API key. No account.**

Every record ships a `record_hash` (canonical SHA-256) plus its official source and observation time, so a buyer can **recompute the hash offline** and check it against a free endpoint. Pure description — no advice, no forecasts.

---

## ▶ Transacting agents start here

**`GET https://truthbear-tg-counter.zeabur.app/agent/tool`**

One free call returns the whole machine-readable contract: tool name and summary, **all entry points**,
**status-code semantics** (`200 / 400 / 402 / 404 / 409 / 429 / 502 / 503`) and **pricing**.
Point your framework's tool loader at that URL and you have everything needed to transact — no signup, no key.

Sibling entry points on the same host:

| Entry | Method | Use |
|---|---|---|
| `/agent/tool` | `GET` | **Start here.** Machine-readable contract + status semantics + pricing |
| `/agent/query` | `POST` | Structured query in, structured answer out |
| `/webhook/research` | `POST` | Longer research jobs, gated by an explicit cost-consent step |

Then buy directly from the signal service below — or let the plugin do it for you.

- **Signal service** — `https://aeml-x402.zeabur.app`
- **npm plugin** — [`plugin-gauge`](https://www.npmjs.com/package/plugin-gauge) (ElizaOS)

---

## Free surfaces (no payment, no key)

| What you want | Free endpoint |
|---|---|
| Everything that is for sale, with prices & schemas | `GET /manifest` · `GET /.well-known/x402` |
| Plain-text brief for LLM agents | `GET /llms.txt` |
| Signal catalog **with valid `signal_id` × `entity` pairs** | `GET /gauge/catalog` → `signals[].entities[]` |
| Which add-on dimensions a signal actually has | same catalog → `signals[].dims_available` |
| Regions, watchlists, sample ids | `GET /gauge/preview` |
| Check any `record_hash` we ever issued | `GET /gauge/verify?hash=<record_hash>` |
| Check a record **you were shown** (anti-forgery) | `POST /verify` with the record body |
| Whether each listed claim is falsifiable right now | `GET /gauge/falsifiability` |

> **Pair `entity` with `signal_id`.** They are not independent — take valid pairs from `/gauge/catalog`.
> Required parameters are marked `required — …` in every `inputSchema`; optional ones `optional — …`.

## Buy one record (about 10 lines)

```js
import { wrapFetchWithPayment } from 'x402-fetch';
import { privateKeyToAccount } from 'viem/accounts';

const account = privateKeyToAccount(process.env.AGENT_PRIVATE_KEY);
// Default client cap is $0.10 — raise it explicitly for higher-priced resources.
const pay = wrapFetchWithPayment(fetch, account, 1_000_000n); // $1.00

const r = await pay(
  'https://aeml-x402.zeabur.app/gauge?signal_id=hydrology.river-level&entity=03255000',
  { headers: { accept: 'application/json' } },
);
const record = await r.json();
console.log(record.record_hash, record.provenance.freshness);
```

Both rails are live and independently verified: **Base** (EIP-3009, gasless) and **Solana** (facilitator pays the fee — the buyer needs no SOL).

## Verify what you bought

Three independent ways, in increasing order of trust:

1. **Online** — `GET /gauge/verify?hash=<record_hash>` → confirms we issued it. Free.
2. **Offline** — list endpoints accept `?verifiable=1`, which attaches `_hash_core` to every row: the exact bytes we hashed. Recompute SHA-256 over the canonical form and compare. **Zero trust in us.** See [`verifier/`](./verifier).
3. **Anti-forgery** — shown a card claiming a Truth Bear reading? `POST /verify` with that record. `match:false` means it was not what we published. The free lookup deliberately does **not** hand back the reading itself.

## Honest failure

If a line genuinely has no ruler / no statistical strata / no data for that pair, the endpoint returns **`422` with `no_charge: true`** and a machine-readable `reason` — **you are not charged**. We would rather return nothing than sell a payload of nulls.

## What is in this repo

| Path | What | Source of truth |
|---|---|---|
| [`plugin-gauge/`](./plugin-gauge) | ElizaOS plugin, published on npm as `plugin-gauge` | **This repo** — edit here, then `npm publish` |
| [`verifier/`](./verifier) | Standalone offline verifier — recompute `record_hash` yourself, no network | Mirrored from the service; a fingerprint check fails the build if it drifts |

## Scope

Screening-level, not decision-grade. We state observable, sourced facts and the downstream checkpoints; the judgement is yours. A `record_hash` attests **one official reading** — nothing else. "Verified by Truth Bear" claims about anything beyond that single reading are misuse.

## License

See [LICENSE](./LICENSE).

---

<sub>可驗證的官方事實訊號，AI 代理按次付費（x402 · USDC on Base/Solana，免 API 金鑰）。每筆帶 record_hash 與官方來源，可離線自驗。純描述、不判斷、不預測。</sub>
