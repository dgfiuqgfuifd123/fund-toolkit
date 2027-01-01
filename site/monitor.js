// 从公开快照读取数据，所有渲染在浏览器内完成。
const el = id => document.getElementById(id);
function rows(target, items, describe) {
  const node = el(target);
  node.replaceChildren();
  if (!items.length) { node.textContent = '暂无数据'; return; }
  for (const item of items) {
    const row = document.createElement('div');
    row.className = 'row' + (item.changed ? ' changed' : '');
    row.textContent = describe(item);
    node.append(row);
  }
}
function latest(items) {
  return [...new Map(items.map(item => [item.code, item])).values()];
}
async function init() {
  const response = await fetch(location.protocol==='http:' && location.hostname==='127.0.0.1'?'/api/monitor':'data/snapshot.json', {cache:'no-cache'});
  if (!response.ok) throw new Error('公开快照尚未生成');
  const data = await response.json();
  el('updated').textContent = '快照时间 ' + data.generated + '，行情可能存在延迟';
  rows('purchase', latest(data.purchase), r =>
    r.code + ' · ' + r.status + ' · 日限额 ' + (r.daily_limit ?? '未知') + ' · ' + r.observed);
  rows('premium', latest(data.premium), r =>
    r.code + ' · 溢价 ' + r.premium_pct + '% · ' + r.observed);
  for (const kind of [...new Set(data.funds.map(f => f.type).filter(Boolean))].sort()) {
    const option = document.createElement('option');
    option.value = kind; option.textContent = kind; el('kind').append(option);
  }
  function search() {
    const q = el('query').value.trim().toLowerCase(), kind = el('kind').value;
    const matches = data.funds.filter(f => (!kind || f.type === kind) &&
      (f.code.includes(q) || f.name.toLowerCase().includes(q)));
    rows('results', matches.slice(0,100), f => f.code + ' · ' + f.name + ' · ' + f.type);
  }
  el('query').addEventListener('input', search);
  el('kind').addEventListener('change', search);
  search();
}
init().catch(e => { el('updated').className = 'error'; el('updated').textContent = e.message; });
