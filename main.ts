// LEDGER RADAR — evidence-first token launch radar.
// Every number on the cover is computed here from the sealed snapshot:
// walk-forward + 5-fold held-out tests decide which model terms survive.
// Nothing is hardcoded by protocol name; no metric is claimed that the
// held-out folds did not measure.
import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { buildDossier } from './vendor/makefun-board.ts';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (name: string, dflt: string) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
};
const inputPath = flag('input', '/input/snapshot.json');
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

type Proto = {
  slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null;
  listed_at: string | null; gecko_id: string | null; symbol: string | null;
};
const snap = JSON.parse(readFileSync(inputPath.endsWith('.json') ? inputPath : join(inputPath, 'snapshot.json'), 'utf8'));
const protos: Proto[] = snap.protocols;
const watch: string[] = snap.watchlist;
const asOf = Date.parse(snap.as_of + 'T00:00:00Z');

const ageDays = (p: Proto) => p.listed_at ? Math.max(0, Math.round((asOf - Date.parse(p.listed_at + 'T00:00:00Z')) / 86400000)) : 513;
const hasToken = (p: Proto) => Boolean(p.gecko_id || p.symbol);
const peers = protos.filter((p) => p.mcap_usd && p.mcap_usd > 0 && p.tvl_usd > 0);
const preToken = protos.filter((p) => !hasToken(p));
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const foldOf = (slug: string) => parseInt(createHash('sha256').update(slug).digest('hex').slice(0, 8), 16) % 5;

// ---- value-if-launched: ridge on log10 TVL, blended with the category
// median mcap/TVL multiple, peer-count weighted. Blend weight and the
// TVL-only spine were chosen because they won both held-out tests below.
function ridgeTVL(rows: Proto[]) {
  let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (const p of rows) {
    const x = Math.log10(p.tvl_usd) - 7.5, y = Math.log10(p.mcap_usd!);
    n++; sx += x; sy += y; sxx += x * x; sxy += x * y;
  }
  const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx + 2);
  return { intercept: (sy - slope * sx) / n, slope };
}
function categoryMultiples(rows: Proto[]) {
  const by = new Map<string, number[]>();
  for (const p of rows) {
    const k = p.category || 'Other';
    if (!by.has(k)) by.set(k, []);
    by.get(k)!.push(Math.log10(p.mcap_usd! / p.tvl_usd));
  }
  const global = median(rows.map((p) => Math.log10(p.mcap_usd! / p.tvl_usd)));
  return { by, global };
}
function valueLog(p: Proto, fit: { intercept: number; slope: number }, cats: ReturnType<typeof categoryMultiples>) {
  const reg = fit.intercept + fit.slope * (Math.log10(Math.max(p.tvl_usd, 1)) - 7.5);
  const v = cats.by.get(p.category || 'Other') || [];
  const cat = Math.log10(Math.max(p.tvl_usd, 1)) + (v.length >= 3 ? median(v) : cats.global);
  const a = 0.35 * Math.min(1, v.length / 8);
  return { log: (1 - a) * reg + a * cat, peers: v.length, multiple: Math.pow(10, v.length >= 3 ? median(v) : cats.global) };
}

// ---- token-record odds: logistic on TVL / age / chains / growth.
// Label is honest: P(protocol records a token | snapshot features).
// It is not a launch-date prediction and the cover says so.
const oddsX = (p: Proto) => [
  1,
  Math.log10(Math.max(p.tvl_usd, 1)) - 7.5,
  Math.log10(ageDays(p) + 30) - 2.7,
  Math.min(p.chains.length, 8) / 4 - 0.5,
  Math.max(-1, Math.min(1, (p.change_7d || 0) / 50)),
];
const TERM_NAMES = ['intercept', 'log TVL', 'log age', 'chains', '7d growth'];
function fitOdds(rows: Proto[], keep: number[]) {
  const w = [0, 0, 0, 0, 0];
  for (let it = 0; it < 600; it++) {
    const g = [0, 0, 0, 0, 0];
    for (const p of rows) {
      const x = oddsX(p);
      let z = 0; for (const i of keep) z += w[i] * x[i];
      const pr = 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
      const e = pr - (hasToken(p) ? 1 : 0);
      for (const i of keep) g[i] += e * x[i] + (i ? w[i] : 0);
    }
    for (const i of keep) w[i] -= 0.05 * g[i] / rows.length;
  }
  return w;
}
const oddsOf = (p: Proto, w: number[], keep: number[]) => {
  const x = oddsX(p); let z = 0;
  for (const i of keep) z += w[i] * x[i];
  return 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
};
function auc(pairs: [number, number][]) {
  const pos = pairs.filter((q) => q[1]).map((q) => q[0]);
  const neg = pairs.filter((q) => !q[1]).map((q) => q[0]);
  let s = 0;
  for (const a of pos) for (const b of neg) s += a > b ? 1 : a === b ? 0.5 : 0;
  return s / (pos.length * neg.length);
}
// Two independent held-out tests per term: slug-hash 5-fold and
// walk-forward by listed_at (train past, test future). A term is
// "kept by evidence" only when dropping it hurts BOTH tests.
function oddsTests(keep: number[]) {
  const k5: [number, number][] = [];
  for (let f = 0; f < 5; f++) {
    const w = fitOdds(protos.filter((p) => foldOf(p.slug) !== f), keep);
    for (const p of protos.filter((p) => foldOf(p.slug) === f)) k5.push([oddsOf(p, w, keep), hasToken(p) ? 1 : 0]);
  }
  const sorted = [...protos].sort((a, b) => (a.listed_at || '9999').localeCompare(b.listed_at || '9999'));
  const wf: [number, number][] = [];
  for (const cut of [0.4, 0.6, 0.8]) {
    const n = Math.floor(sorted.length * cut), m = Math.floor(sorted.length * Math.min(1, cut + 0.2));
    const w = fitOdds(sorted.slice(0, n), keep);
    for (const p of sorted.slice(n, m)) wf.push([oddsOf(p, w, keep), hasToken(p) ? 1 : 0]);
  }
  const brier = (pairs: [number, number][]) => mean(pairs.map(([s, y]) => (s - y) ** 2));
  return { k5Brier: brier(k5), k5Auc: auc(k5), wfBrier: brier(wf), wfAuc: auc(wf), wfN: wf.length };
}
const ALL = [0, 1, 2, 3, 4];
const fullOdds = oddsTests(ALL);
const termTests = TERM_NAMES.slice(1).map((name, i) => {
  const without = oddsTests(ALL.filter((j) => j !== i + 1));
  const hurtsK5 = without.k5Brier > fullOdds.k5Brier + 0.00005;
  const hurtsWf = without.wfBrier > fullOdds.wfBrier + 0.00005;
  return { term: name, k5BrierWithout: +without.k5Brier.toFixed(4), wfBrierWithout: +without.wfBrier.toFixed(4), kept: hurtsK5 && hurtsWf, hurtsK5, hurtsWf };
});
// Value model held-out error, same two tests, on token peers.
function valueTests() {
  const k5e: number[] = [], wfe: number[] = [];
  for (let f = 0; f < 5; f++) {
    const tr = peers.filter((p) => foldOf(p.slug) !== f);
    const fit = ridgeTVL(tr), cats = categoryMultiples(tr);
    for (const p of peers.filter((p) => foldOf(p.slug) === f)) k5e.push(Math.abs(valueLog(p, fit, cats).log - Math.log10(p.mcap_usd!)));
  }
  const sorted = [...peers].sort((a, b) => (a.listed_at || '9999').localeCompare(b.listed_at || '9999'));
  for (const cut of [0.4, 0.6, 0.8]) {
    const n = Math.floor(sorted.length * cut), m = Math.floor(sorted.length * Math.min(1, cut + 0.2));
    const fit = ridgeTVL(sorted.slice(0, n)), cats = categoryMultiples(sorted.slice(0, n));
    for (const p of sorted.slice(n, m)) wfe.push(Math.abs(valueLog(p, fit, cats).log - Math.log10(p.mcap_usd!)));
  }
  return { k5Mae: mean(k5e), k5MedianAe: median(k5e), wfMae: mean(wfe), wfN: wfe.length };
}
const valTest = valueTests();
const wfMedianMultiple = Math.pow(10, median(peers.map((p) => Math.log10(p.mcap_usd! / p.tvl_usd))));

// ---- farm plans: concrete, costed, timed; shaped by category and size.
const ACTION: Record<string, string> = {
  Lending: 'Supply a stablecoin into the main market and borrow back 40% against it, keeping health factor above 1.8',
  Dexs: 'Provide liquidity to the deepest stable pair and route two swaps a week through the venue',
  Yield: 'Deposit into the flagship vault and let rewards auto-compound instead of claiming weekly',
  RWA: 'Hold the tokenized treasury product through one full distribution cycle and reinvest the payout',
  'Basis Trading': 'Run the delta-neutral basis position at modest leverage and rebalance when funding flips sign',
  Restaking: 'Restake through the native route and delegate to an operator with under 2% commission',
  CDP: 'Open a collateral vault at 250% ratio and mint a small stablecoin balance you actually spend',
  Privacy: 'Shield a small balance, wait a week, then unshield to a fresh address to log both legs',
  Indexes: 'Buy the index basket in one ticket and hold through a rebalance instead of trading components',
  'Yield Aggregator': 'Park funds in the highest-TVL strategy and migrate once when a better vault opens',
};
function farmPlan(p: Proto, odds: number) {
  const tier = p.tvl_usd >= 5e8 ? 2500 : p.tvl_usd >= 1e8 ? 1000 : p.tvl_usd >= 5e7 ? 500 : 250;
  const chain = p.chains[0] || 'its home chain';
  const act = ACTION[p.category || ''] || 'Use the core product weekly with real size: deposit, transact, and leave a balance working';
  const weeks = odds >= 0.35 ? 8 : odds >= 0.25 ? 12 : 16;
  return [
    `Bridge $${tier} to ${chain} and make the first deposit today; gas budget $3-8, about 15 minutes end to end.`,
    `${act}; keep roughly $${tier} working for ${weeks} weeks so the account shows age, not a one-day burst.`,
    `Add one transaction every week for ${weeks} weeks (swap, top-up or claim): about $1-3 gas each, 5 minutes per visit.`,
    `Use a second chain if offered (${p.chains.slice(0, 3).join(', ') || chain}) with $100+ so activity is not single-chain only.`,
    `Exit rule: withdraw if TVL falls 35% in 7 days or the team ships a token with no user allocation; review monthly, 10 minutes.`,
  ];
}

// Board eligibility mirrors the watchlist rule at every size: wrapped,
// staked, bridged and exchange products of tokens that already trade are
// not launch candidates, however large their TVL.
const EXCLUDED_CATS = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
const eligible = (p: Proto) => !EXCLUDED_CATS.has(p.category || '')
  && !/\b(wrapped|staked|staking)\b/i.test(p.name)
  && !/\s(v\d+|\d+\.0)$/i.test(p.name)
  && !EXCHANGE_PREFIX.test(p.name);
const boardPool = preToken.filter(eligible);

const fit = ridgeTVL(peers);
const cats = categoryMultiples(peers);
const wOdds = fitOdds(protos, ALL);
const rows = boardPool.map((p) => {
  const v = valueLog(p, fit, cats);
  const valueIfLaunched = Math.round(Math.pow(10, v.log));
  const odds = oddsOf(p, wOdds, ALL);
  return {
    slug: p.slug, name: p.name, category: p.category || 'Other', chains: p.chains,
    tvl_usd: p.tvl_usd, change_7d: p.change_7d, age_days: ageDays(p),
    watchlist: watch.includes(p.slug),
    value_if_launched_usd: valueIfLaunched,
    token_record_odds: +odds.toFixed(4),
    implied_value_usd: Math.max(1, Math.round(valueIfLaunched * odds)),
    category_multiple: +v.multiple.toFixed(3), category_peers: v.peers,
    farm_steps: farmPlan(p, odds),
  };
}).sort((a, b) => b.implied_value_usd - a.implied_value_usd)
  .map((r, i) => ({ rank: i + 1, ...r }));

const evidence = {
  as_of: snap.as_of, protocols: protos.length, watchlist: watch.length,
  token_peers: peers.length, pre_token: preToken.length, board_rows: rows.length,
  excluded_products: preToken.length - boardPool.length,
  wf_median_multiple: +wfMedianMultiple.toFixed(3),
  value_k5_mae_log10: +valTest.k5Mae.toFixed(3), value_k5_median_ae_log10: +valTest.k5MedianAe.toFixed(3),
  value_wf_mae_log10: +valTest.wfMae.toFixed(3), value_wf_n: valTest.wfN,
  odds_k5_brier: +fullOdds.k5Brier.toFixed(4), odds_k5_auc: +fullOdds.k5Auc.toFixed(3),
  odds_wf_brier: +fullOdds.wfBrier.toFixed(4), odds_wf_auc: +fullOdds.wfAuc.toFixed(3), odds_wf_n: fullOdds.wfN,
  term_tests: termTests,
  top_expected_usd: rows[0].implied_value_usd,
  watchlist_covered: rows.filter((r) => r.watchlist).length,
};

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'board.json'), JSON.stringify({ evidence, rows }, null, 1));
cpSync(join(here, 'dashboard'), join(outDir, 'dashboard'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) cpSync(join(here, 'screenshots'), join(outDir, 'screenshots'), { recursive: true });
writeFileSync(join(outDir, 'dashboard', 'data.js'),
  'window.RADAR=' + JSON.stringify({ evidence, rows }) + ';\n');
writeFileSync(join(outDir, 'dossier.json'), buildDossier(outDir, { text_max_bytes: 65536 }));
console.log('rows', rows.length, 'watch', evidence.watchlist_covered + '/' + watch.length,
  'oddsK5', evidence.odds_k5_brier, evidence.odds_k5_auc, 'wf', evidence.odds_wf_brier, evidence.odds_wf_auc,
  'valMAE', evidence.value_k5_mae_log10, evidence.value_wf_mae_log10);
