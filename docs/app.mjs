import {STORAGE_KEY, MARKET_KEY, validateHoldings, validateHolding, validateMarket,
  mergeHoldings, analyze, parseCSV, toCSV} from './portfolio.mjs';
import {fetchMarket} from './market.mjs';
import {INDICES_KEY, INDICES, validateIndices, fetchIndices} from './indices.mjs';

const $ = selector => document.querySelector(selector);
const money = n => n == null ? '—' : `${Math.round(n).toLocaleString('ko-KR')}원`;
const percent = n => n == null ? '—' : `${n > 0 ? '+' : ''}${n.toFixed(2)}%`;
const tone = n => n > 0 ? 'positive' : n < 0 ? 'negative' : '';
const html = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date = value => new Date(value).toLocaleString('sv-SE', {timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).replaceAll('-', '.');
let holdings = [], market = null, items = [], busy = false, fatalStorage = false;
let refreshAfterCurrent = false;
let indexPrices = [], failedIndices = [], indicesBusy = false;

function notice(selector, text) { const box = $(selector); box.textContent = text; box.className = text ? 'notice' : ''; }
function message(text) { notice('#message', text); }
try {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved !== null) holdings = validateHoldings(JSON.parse(saved));
} catch (_) {
  fatalStorage = true;
  notice('#storage-notice', '이 브라우저의 저장 기록을 읽을 수 없습니다. 기존 기록을 보호하기 위해 변경을 중지했습니다. CSV 백업 버튼으로 원본을 보관하세요.');
}
try {
  const saved = localStorage.getItem(MARKET_KEY);
  if (saved) market = validateMarket(JSON.parse(saved));
} catch (_) { /* Invalid public cache must not prevent loading private records. */ }

try {
  const saved = localStorage.getItem(INDICES_KEY);
  if (saved) indexPrices = validateIndices(JSON.parse(saved)).items;
} catch (_) { /* Public index cache is separate from private portfolio records. */ }

function renderIndices() {
  for (const index of INDICES) {
    const card = document.querySelector(`[data-index="${index.id}"]`);
    const quote = indexPrices.find(item => item.id === index.id);
    card.querySelector('.index-value').textContent = quote ? quote.value.toLocaleString('en-US', {minimumFractionDigits:2, maximumFractionDigits:2}) : '—';
    const change = card.querySelector('.index-change');
    change.textContent = percent(quote?.change_rate);
    change.className = `index-change ${tone(quote?.change_rate)}`;
    card.title = quote ? `${index.name} · ${quote.source_time ? `제공처 기준 ${date(quote.source_time)} · ` : ''}조회 ${date(quote.fetched_at)} (한국시간)` : `${index.name} · 아직 조회하지 못했습니다.`;
  }
  const details = failedIndices.map(id => {
    const index = INDICES.find(item => item.id === id);
    const quote = indexPrices.find(item => item.id === id);
    return quote ? `${index.name}: ${date(quote.fetched_at)} 조회값 유지` : `${index.name}: 조회 불가`;
  });
  const text = !navigator.onLine ? '오프라인: 지수는 마지막 조회값입니다.' : details.length ? details.join(' / ') : '지수: 15분 간격 수집값 · 실시간 시세 아님';
  $('#indices-notice').textContent = text;
  $('#indices-notice').hidden = !text;
}
async function refreshIndices() {
  if (indicesBusy) return;
  indicesBusy = true;
  try {
    const results = await fetchIndices();
    failedIndices = results.filter(result => !result.item || result.stale).map(result => result.id);
    for (const result of results) {
      if (!result.item) continue;
      const previous = indexPrices.find(item => item.id === result.id);
      if (previous && Date.parse(previous.fetched_at) > Date.parse(result.item.fetched_at)) continue;
      indexPrices = [...indexPrices.filter(item => item.id !== result.id), result.item];
    }
    try { localStorage.setItem(INDICES_KEY, JSON.stringify(validateIndices({version:1, items:indexPrices}))); }
    catch (_) { /* Fresh public data can still be displayed without a cache. */ }
  } catch (_) { failedIndices = INDICES.map(index => index.id); }
  finally { indicesBusy = false; renderIndices(); }
}

function persist(next) {
  if (fatalStorage) throw Error('기존 저장 기록을 읽을 수 없어 변경하지 않았습니다. 먼저 원본을 백업해 주세요.');
  const valid = validateHoldings(next);
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(valid)); }
  catch (_) { throw Error('저장공간에 기록하지 못했습니다. 저장 권한이나 남은 공간을 확인해 주세요. 변경은 적용하지 않았습니다.'); }
  holdings = valid;
  render();
}

function render() {
  renderIndices();
  const result = analyze(holdings, market); items = result.items;
  const s = result.summary;
  $('#valuation').textContent = money(s.valuation); $('#invested').textContent = money(s.invested);
  $('#profit').textContent = money(s.profit); $('#profit').className = tone(s.profit);
  $('#return-rate').textContent = `수익률 ${percent(s.return_rate)}`; $('#return-rate').className = tone(s.return_rate);
  $('#count').textContent = items.length;
  $('#updated').textContent = market ? date(market.collected_at) : '아직 조회하지 않음';
  const stale = market && Date.now() - Date.parse(market.collected_at) > 3600_000;
  notice('#market-notice', !navigator.onLine ? '오프라인입니다. 마지막 조회 가격으로 계산하며 최신 시세가 아닙니다.' : stale ? '마지막 조회 후 1시간이 지났습니다. 시세 조회 버튼을 눌러 가격을 확인하세요.' : '');
  message(s.complete ? '' : '시세가 없는 종목이 있습니다. 전체 평가금액과 손익은 계산하지 않았습니다.');
  $('#holdings').innerHTML = items.length ? items.map(item => `
    <article class="holding">
      <div class="holding-top">
        <h3 title="${html(item.name)}">${html(item.name)}</h3>
        <span class="holding-daily ${tone(item.change_rate)}" aria-label="금일 등락률 ${percent(item.change_rate)}" title="금일 등락률 (마지막 조회 시세 기준)">${percent(item.change_rate)}</span>
        <strong class="holding-return ${tone(item.return_rate)}" aria-label="누적 수익률 ${percent(item.return_rate)}" title="${html(item.error || '누적 수익률')}">${percent(item.return_rate)}</strong>
      </div>
      <div class="holding-details"><div><span>투자금액</span><strong title="${money(item.invested)}">${money(item.invested)}</strong></div><div><span>평가손익</span><strong class="${tone(item.profit)}" title="${money(item.profit)}">${money(item.profit)}</strong></div></div>
    </article>`).join('') : '<div class="empty"><h3>첫 ETF를 기록해 보세요.</h3><p>종목을 추가하거나 PC에서 사용하던 CSV를 가져오세요.</p></div>';
}

async function refresh() {
  if (busy) return;
  busy = true; $('#refresh').disabled = true; $('#refresh').textContent = '조회 중…';
  const indicesTask = refreshIndices();
  try {
    market = await fetchMarket();
    try { localStorage.setItem(MARKET_KEY, JSON.stringify(market)); } catch (_) { /* Online prices still work without cache. */ }
    render();
  } catch (error) {
    render();
    notice('#market-notice', `${error.message} ${market ? '마지막 조회 가격을 유지합니다. 위의 조회 시각을 확인해 주세요.' : '인터넷 연결을 확인한 뒤 다시 시도해 주세요.'}`);
  } finally {
    await indicesTask;
    busy = false; $('#refresh').disabled = false; $('#refresh').textContent = '↻ 시세 조회';
    const queued = refreshAfterCurrent;
    refreshAfterCurrent = false;
    if (queued && !document.hidden && navigator.onLine) refresh();
  }
}

function openEditor(item) {
  $('#holding-form').reset(); $('#form-error').textContent = ''; $('#search-results').replaceChildren();
  $('#code').readOnly = Boolean(item); $('#search').disabled = Boolean(item);
  $('#editor-title').textContent = item ? 'ETF 수정' : 'ETF 추가';
  if (item) for (const key of ['code','name','buy','invested']) $('#holding-form').elements[key].value = item[key];
  $('#search-status').textContent = market ? '종목명이나 코드로 검색하세요.' : '시세 조회 후 검색할 수 있습니다. 아래에 직접 입력할 수도 있어요.';
  $('#editor').showModal();
}
$('#search').addEventListener('input', () => {
  const query = $('#search').value.trim().toLowerCase();
  const results = query ? (market?.items || []).filter(x => x.name.toLowerCase().includes(query) || x.code.includes(query)).slice(0,15) : [];
  $('#search-results').replaceChildren(...results.map(item => {
    const button = document.createElement('button'); button.type = 'button'; button.textContent = `${item.name} · ${item.code}`;
    button.onclick = () => { $('#code').value = item.code; $('#name').value = item.name; $('#search-results').replaceChildren(); }; return button;
  }));
});
$('#holding-form').addEventListener('submit', event => {
  event.preventDefault();
  try {
    const item = validateHolding(Object.fromEntries(new FormData(event.target)));
    if (!$('#code').readOnly && holdings.some(row => row.code === item.code) && !confirm('이미 등록한 종목입니다. 투자 정보를 덮어쓸까요?')) return;
    persist(mergeHoldings(holdings, [item])); $('#editor').close();
  } catch (error) { $('#form-error').textContent = error.message; }
});
function download(content, filename, type) {
  const url = URL.createObjectURL(new Blob([content], {type}));
  const link = document.createElement('a'); link.href = url; link.download = filename; document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
$('#export').onclick = () => {
  if (fatalStorage) {
    try { download(localStorage.getItem(STORAGE_KEY) || '', 'portfolio-recovery.txt', 'text/plain;charset=utf-8'); }
    catch (_) { message('저장공간 접근이 차단되어 백업할 수 없습니다. 브라우저 설정을 확인해 주세요.'); }
  } else download(toCSV(holdings), 'my_portfolio.csv', 'text/csv;charset=utf-8');
};
$('#csv-file').addEventListener('change', async event => {
  const file = event.target.files[0]; if (!file) return;
  try {
    if (file.size > 1024 * 1024) throw Error('CSV 파일은 1MB 이하로 선택해 주세요.');
    const rows = parseCSV(await file.text());
    if (!confirm(`${rows.length}개 종목을 가져올까요? 같은 종목코드의 투자 정보는 파일의 값으로 바뀝니다.`)) return;
    persist(mergeHoldings(holdings, rows)); message(`${rows.length}개 종목을 가져왔습니다.`);
  } catch (error) { message(error.message); } finally { event.target.value = ''; }
});
$('#close').onclick = () => $('#editor').close();
$('#add').onclick = () => openEditor();
$('#refresh').onclick = refresh;
function refreshWhenVisible() {
  render();
  if (document.hidden || !navigator.onLine) return;
  // A suspended request may still be pending when iOS restores the app.
  if (busy) refreshAfterCurrent = true;
  else refresh();
}
let wasHidden = document.hidden;
function resumeApp() {
  if (document.hidden || !wasHidden) return;
  wasHidden = false;
  refreshWhenVisible();
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) wasHidden = true;
  else resumeApp();
});
window.addEventListener('pagehide', () => { wasHidden = true; });
window.addEventListener('pageshow', event => {
  if (event.persisted) resumeApp();
});
window.addEventListener('online', refreshWhenVisible);
window.addEventListener('offline', render);
window.addEventListener('storage', event => {
  if (event.key !== STORAGE_KEY) return;
  try { holdings = validateHoldings(JSON.parse(event.newValue || '[]')); render(); }
  catch (_) { fatalStorage = true; notice('#storage-notice', '다른 창의 기록을 읽을 수 없습니다. 새로 열기 전에 원본을 백업해 주세요.'); }
});
if ('serviceWorker' in navigator) {
  // An existing home-screen window needs to load the newly activated assets.
  const wasControlled = Boolean(navigator.serviceWorker.controller);
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!wasControlled || reloading) return;
    reloading = true;
    // Keep any unsaved editor input until the user closes the dialog.
    const reloadWhenReady = () => {
      if ($('#editor').open) $('#editor').addEventListener('close', () => location.reload(), {once:true});
      else location.reload();
    };
    reloadWhenReady();
  });
  navigator.serviceWorker.register('./sw.js', {updateViaCache:'none'}).then(registration => {
    registration.update().catch(() => {});
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) registration.update().catch(() => {});
    });
  }).catch(() => {});
}
render();
if (navigator.onLine && !document.hidden) refresh();
