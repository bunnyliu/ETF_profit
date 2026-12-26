// Public market identifiers only: holdings never enter these requests.
export const INDICES_KEY = 'etf-profit.indices.v1';
export const INDICES = [
  {id:'KOSPI', name:'코스피', url:'https://m.stock.naver.com/api/index/KOSPI/basic'},
  {id:'KOSDAQ', name:'코스닥', url:'https://m.stock.naver.com/api/index/KOSDAQ/basic'},
  {id:'SP500', name:'S&P 500', url:'https://api.stock.naver.com/index/.INX/basic'},
];
const number = value => {
  if (typeof value !== 'string' && typeof value !== 'number') return NaN;
  if (String(value).trim() === '') return NaN;
  return Number(String(value).replace(/,/g, ''));
};
export function normalizeIndex(id, data, fetchedAt = new Date().toISOString()) {
  if (!INDICES.some(item => item.id === id)) throw Error('알 수 없는 지수입니다.');
  const value = number(data?.closePrice);
  let change_rate = number(data?.fluctuationsRatio);
  if (!(value > 0 && Number.isFinite(value)) || !Number.isFinite(change_rate) || !Number.isFinite(Date.parse(fetchedAt))) {
    throw Error('지수 응답을 확인할 수 없습니다.');
  }
  const direction = String(data.compareToPreviousPrice?.code || '');
  if (['4','5'].includes(direction)) change_rate = -Math.abs(change_rate);
  else if (['1','2'].includes(direction)) change_rate = Math.abs(change_rate);
  else if (direction === '3') change_rate = 0;
  const sourceTime = data.localTradedAt;
  return {id, value, change_rate, fetched_at:fetchedAt,
    source_time:typeof sourceTime === 'string' && Number.isFinite(Date.parse(sourceTime)) ? sourceTime : null};
}
export function validateIndices(snapshot) {
  if (snapshot?.version !== 1 || !Array.isArray(snapshot.items) || snapshot.items.length > INDICES.length) throw Error('지수 저장 형식 오류');
  const seen = new Set();
  for (const item of snapshot.items) {
    if (!INDICES.some(index => index.id === item.id) || seen.has(item.id) ||
        !(typeof item.value === 'number' && Number.isFinite(item.value) && item.value > 0) ||
        !(typeof item.change_rate === 'number' && Number.isFinite(item.change_rate)) ||
        !Number.isFinite(Date.parse(item.fetched_at)) ||
        (item.source_time !== null && !Number.isFinite(Date.parse(item.source_time)))) throw Error('지수 저장 값 오류');
    seen.add(item.id);
  }
  return snapshot;
}
export async function fetchIndices(fetchImpl = fetch, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // Read the Pages snapshot: provider APIs reject cross-origin browser reads.
    const url = new URL('./indices.json', import.meta.url);
    url.searchParams.set('_', Date.now());
    const response = await fetchImpl(url.href, {signal:controller.signal, cache:'no-store', credentials:'omit', referrerPolicy:'no-referrer'});
    if (!response.ok) throw Error('지수 조회 실패');
    const snapshot = validateIndices(await response.json());
    const delayed = !Number.isFinite(Date.parse(snapshot.collected_at)) || Date.now() - Date.parse(snapshot.collected_at) > 2 * 3600_000;
    const failed = new Set(Array.isArray(snapshot.failed) ? snapshot.failed : []);
    return INDICES.map(index => ({id:index.id, item:snapshot.items.find(item => item.id === index.id) || null, stale:delayed || failed.has(index.id)}));
  } catch (_) { return INDICES.map(index => ({id:index.id, item:null})); }
  finally { clearTimeout(timer); }
}
