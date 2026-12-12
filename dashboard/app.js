const { evidence: E, rows } = window.RADAR;
const $ = (id) => document.getElementById(id);
const money = (v) => v >= 1e9 ? '$' + (v / 1e9).toFixed(2) + 'B'
  : v >= 1e6 ? '$' + (v / 1e6).toFixed(1) + 'M'
  : v >= 1e3 ? '$' + (v / 1e3).toFixed(0) + 'k' : '$' + v;
const pct = (v) => (v * 100).toFixed(0) + '%';

const coverStats = [
  [E.protocols, 'protocols scanned'],
  [E.watchlist_covered + '/' + E.watchlist, 'watchlist covered'],
  [E.board_rows, 'pre-token ranked'],
  [E.token_peers, 'token peers fitted'],
  [E.wf_median_multiple + '×', 'median peer mcap/TVL'],
  [E.odds_k5_brier, 'odds Brier (5-fold)'],
  [E.odds_k5_auc, 'odds AUC (5-fold)'],
  [money(E.top_expected_usd), 'top expected value'],
];
$('cover').innerHTML = coverStats.map(([v, l]) =>
  `<div class="stat"><b>${v}</b><span>${l}</span></div>`).join('');
$('integrity').textContent =
  `INTEGRITY STRIP · sealed snapshot ${E.as_of} · deterministic rerun, same bytes · ` +
  `no protocol name is hardcoded · walk-forward odds Brier ${E.odds_wf_brier} / AUC ${E.odds_wf_auc} (n=${E.odds_wf_n}) · ` +
  `value error ${E.value_k5_mae_log10} log10 MAE 5-fold, ${E.value_wf_mae_log10} walk-forward (n=${E.value_wf_n}) · ` +
  `weak odds are printed, not hidden: this radar ranks, it does not promise a launch.`;

const termLine = E.term_tests.map((t) =>
  `<li><code>${t.term}</code> — dropping it: Brier ${t.k5BrierWithout} (5-fold), ${t.wfBrierWithout} (walk-forward) → ` +
  `<b>${t.kept ? 'KEPT by both tests' : 'not proven by both tests'}</b></li>`).join('');
$('method').innerHTML = `
 <div class="card"><h2>HOW THE NUMBER IS BUILT</h2>
  <p><code>expected = value-if-launched × token-record odds</code></p>
  <p>Value-if-launched blends a ridge fit of log mcap on log TVL over ${E.token_peers} token peers
  with the category median mcap/TVL multiple, weighted by peer count. Held-out error:
  ${E.value_k5_mae_log10} log10 MAE (5-fold, median AE ${E.value_k5_median_ae_log10}),
  ${E.value_wf_mae_log10} walk-forward. A 0.69 log10 MAE means typical misses near 5× — the board
  is a ranking with error bars, not a price quote.</p>
  <p>Odds are logistic on TVL, age, chains and 7d growth, label = records a token today.
  Brier ${E.odds_k5_brier}, AUC ${E.odds_k5_auc} held out — barely above chance, and printed anyway.</p></div>
 <div class="card"><h2>EVERY TERM TESTED TWICE</h2><ul>${termLine}</ul>
  <p>Accounting: ${E.protocols} scanned = ${E.token_peers} peers with mcap + ${E.board_rows} eligible pre-token ranked
  + ${E.excluded_products} wrapped/staked/bridged/CEX products excluded by the watchlist rule
  + the rest already trading without mcap. Watchlist ${E.watchlist_covered}/${E.watchlist} covered;
  the floor is never the ceiling, so ${E.board_rows - E.watchlist} rows sit below it.</p></div>`;

const cats = [...new Set(rows.map((r) => r.category))].sort();
$('cat').innerHTML = '<option value="">All categories</option>' +
  cats.map((c) => `<option>${c}</option>`).join('');
let selected = rows[0];

function detail(r) {
  selected = r;
  $('detail').innerHTML = `
   <h2>#${r.rank} ${r.name} ${r.watchlist ? '<span class="watch">WATCHLIST</span>' : ''}</h2>
   <div>${r.category} · ${r.chains.join(', ') || 'chain unlisted'} · records no token</div>
   <div class="kv">
     <span>TVL</span><b>${money(r.tvl_usd)}</b>
     <span>7d change</span><b>${r.change_7d == null ? 'unreported' : r.change_7d.toFixed(1) + '%'}</b>
     <span>Tracked age</span><b>${r.age_days} days</b>
     <span>Category multiple</span><b>${r.category_multiple}× TVL (${r.category_peers} peers)</b>
     <span>Value if launched</span><b>${money(r.value_if_launched_usd)}</b>
     <span>Token-record odds</span><b>${pct(r.token_record_odds)}</b>
     <span>Expected value</span><b>${money(r.implied_value_usd)}</b>
   </div>
   <h3>FARM PLAN — COSTED, TIMED, WITH AN EXIT</h3>
   <ol>${r.farm_steps.map((s) => `<li>${s}</li>`).join('')}</ol>`;
  document.querySelectorAll('#rows tr').forEach((tr) =>
    tr.classList.toggle('sel', tr.dataset.slug === r.slug));
}
function render() {
  const q = $('q').value.toLowerCase(), cat = $('cat').value,
    scope = $('scope').value, sort = $('sort').value;
  let list = rows.filter((r) =>
    (!q || (r.name + ' ' + r.slug).toLowerCase().includes(q)) &&
    (!cat || r.category === cat) &&
    (scope !== 'watch' || r.watchlist) &&
    (scope !== 'big' || r.tvl_usd >= 5e7));
  list = [...list].sort((a, b) => b[sort] - a[sort]).slice(0, 120);
  $('count').textContent = list.length + ' shown';
  $('rows').innerHTML = list.map((r) => `<tr data-slug="${r.slug}">
    <td>${r.rank}</td><td><b>${r.name}</b> ${r.watchlist ? '<span class="watch">W</span>' : ''}</td>
    <td>${r.category}</td><td class="n">${money(r.tvl_usd)}</td>
    <td class="n ${r.change_7d >= 0 ? 'pos' : 'neg'}">${r.change_7d == null ? '—' : r.change_7d.toFixed(1) + '%'}</td>
    <td class="n">${r.age_days}d</td><td class="n">${money(r.value_if_launched_usd)}</td>
    <td class="n">${pct(r.token_record_odds)}</td><td class="n"><b>${money(r.implied_value_usd)}</b></td>
    <td class="n">${r.category_multiple}× (${r.category_peers})</td></tr>`).join('');
  document.querySelectorAll('#rows tr').forEach((tr) =>
    tr.onclick = () => detail(rows.find((r) => r.slug === tr.dataset.slug)));
  if (list.length && !list.includes(selected)) detail(list[0]); else detail(selected);
}
for (const id of ['q', 'cat', 'scope', 'sort']) $(id).addEventListener('input', render);
// Screenshot staging: ?shot=detail picks rank 3, ?shot=filtered narrows the board.
const shot = new URLSearchParams(location.search).get('shot');
if (shot === 'filtered') { $('scope').value = 'watch'; }
render();
if (shot === 'detail') detail(rows[2]);
