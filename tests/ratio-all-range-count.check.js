/**
 * 回归：「全部区间」后面也要显示总题数，且与列表题数口径一致 —— 2026-11-26
 *
 * 用户诉求：面板里每个正确率区间都有 (N题)，「全部区间」后面没有，要补上总题数。
 *
 * 断言：
 *   A. 「全部区间」文案带 (N题)；
 *   B. N == 选「全部区间」时列表显示的总题数（pageMeta「共 X 题」）；
 *   C. 各区间（当前 5 段）的 (N题) == 选中该区间后列表题数；
 *   D. 各区间题数之和 <= 总题数（正确率缺失的题不进任何区间，但属于总题数）；
 *   E. 叠加模块筛选后，「全部区间」总题数跟着变，仍等于列表题数；
 *   F. 全程无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/ratio-all-range-count.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/2800题_官方分类版/2800题_合并.json';
const TMP = path.join(os.tmpdir(), 'ratio-all-range-test');

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

function buildFixture() {
  if (!fs.existsSync(SRC)) return null;
  const src = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const by = {};
  src.questions.forEach(q => { (by[q.bigCategory] = by[q.bigCategory] || []).push(q); });
  const mods = Object.keys(by).filter(m => by[m].length >= 8).slice(0, 3);
  const pool = [];
  mods.forEach(m => by[m].slice(0, 20).forEach(q => pool.push(q)));
  if (pool.length < 40) return null;
  const out = pool.map((q, i) => {
    const c = JSON.parse(JSON.stringify(q));
    c.source = '2024年国家公务员录用考试《行测》（副省）第' + (i + 1) + '题';
    // 造分数段：每 4 题覆盖 5/20/50/70/90，另留 1 题无正确率（验证「总题数 > 区间之和」）
    const ratios = [5, 20, 50, 70, 90];
    const meta = Object.assign({}, c.questionMeta);
    if (i % 11 === 10) { delete meta.correctRatio; }
    else { meta.correctRatio = ratios[i % ratios.length]; }
    c.questionMeta = meta;
    return c;
  });
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, '行测_区间题数测试' + out.length + '题.json');
  fs.writeFileSync(file, JSON.stringify({ name: '行测_区间题数测试', questionCount: out.length, questions: out }));
  return file;
}

// 打开排序/区间面板，返回各选项文案
async function openPanel(p) {
  await p.evaluate(() => document.getElementById('sfMultiBtn').click());
  await sleep(300);
  return p.evaluate(() => {
    const out = {};
    document.querySelectorAll('#sfMultiPanel .sf-opt').forEach(o => {
      out[o.getAttribute('data-group') + ':' + o.getAttribute('data-value')] = o.textContent.trim();
    });
    return out;
  });
}
const closePanel = p => p.evaluate(() => { try { document.getElementById('sfMultiBtn').click(); } catch (e) {} });
const listTotal = p => p.evaluate(() => {
  const t = (document.getElementById('pageMeta').textContent || '');
  const m = t.match(/共\s*(\d+)\s*题/);
  if (m) return Number(m[1]);
  // 无分页时（<=1 页且没显示 pageMeta）用卡片数兜底
  return document.querySelectorAll('#content .question-card, #content .q-card, #content [id^="question-"]').length;
});
const pickRange = async (p, v) => {
  await p.evaluate(val => {
    document.getElementById('sfMultiBtn').click();
    const o = document.querySelector('#sfMultiPanel .sf-opt[data-group="range"][data-value="' + val + '"]');
    if (o) o.click();
  }, v);
  await sleep(500);
};
const num = s => { const m = String(s || '').match(/\((\d+)题\)/); return m ? Number(m[1]) : null; };

(async () => {
  const fixture = buildFixture();
  if (!fixture) { console.error('源题库不存在或题目不足：' + SRC); process.exit(2); }

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { await d.dismiss(); });

  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.setInputFiles('#fileInput', [fixture]);
  for (let i = 0; i < 60; i++) {
    await sleep(400);
    if (await p.evaluate(() => getZoneQuestions('gk', '__all__').length) >= 40) break;
  }
  await p.evaluate(() => switchZone('gk'));
  await sleep(1200);

  // —— A / B：全部区间的总题数 ——
  let opts = await openPanel(p);
  console.log('  选项:', JSON.stringify(opts));
  const allText = opts['range:all'] || '';
  const allN = num(allText);
  const uiTotal = await listTotal(p);
  check('A1 「全部区间」带 (N题)', allN !== null, JSON.stringify(allText));
  check('B1 总题数 == 列表总题数', allN === uiTotal, allN + ' vs ' + uiTotal);

  // —— C / D：各区间题数与列表一致 ——
  /* [RANGE 2026-12-13] 区间由 4 段改为 5 段（0-20 / 21-40 / 41-60 / 61-80 / 81-100）：
     这里从面板实读区间值，不再写死数组，改段数时测试无需同步改。 */
  const ranges = Object.keys(opts).filter(k => k.indexOf('range:') === 0 && k !== 'range:all')
    .map(k => k.slice('range:'.length));
  const sums = [];
  for (const r of ranges) {
    const labelN = num(opts['range:' + r]);
    sums.push(labelN);
    await pickRange(p, r);
    const shown = await listTotal(p);
    check('C ' + r + ' 标注 ' + labelN + ' == 列表 ' + shown, labelN === shown, labelN + ' vs ' + shown);
  }
  const sum = sums.reduce((a, x) => a + (x || 0), 0);
  check('D1 区间之和 <= 总题数', sum <= allN, sum + ' <= ' + allN);
  // 不写死「总题数 - 无正确率题数」：getRatioValue 对各源的比例字段口径不同，
  // 只保证各段都取到数、且并集不超过总题数（总题数按列表口径算）。
  check('D2 各段题数都取到数', sums.every(n => typeof n === 'number' && n >= 0), JSON.stringify(sums));

  // 回到全部区间
  await pickRange(p, 'all');
  check('B2 切回全部区间后列表 = 总题数', (await listTotal(p)) === allN, allN);

  // —— E：叠加模块筛选后总数联动 ——
  const modCount = await p.evaluate(() => {
    const sel = document.getElementById('moduleFilter');
    const vals = [...sel.options].map(o => o.value).filter(v => v && v !== 'all');
    if (!vals.length) return 0;
    sel.value = vals[0];
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    return vals.length;
  });
  await sleep(800);
  if (modCount) {
    opts = await openPanel(p);
    const n2 = num(opts['range:all']);
    const ui2 = await listTotal(p);
    check('E1 模块筛选后「全部区间」题数联动', n2 !== null && n2 === ui2, n2 + ' vs ' + ui2);
    check('E2 联动后仍小于全部题数', n2 < allN, n2 + ' < ' + allN);
  } else {
    console.log('  （无模块选项，跳过 E）');
  }
  await closePanel(p);

  check('F1 无 JS 报错', errs.length === 0, errs.join(' | '));

  console.log('\n' + (fails === 0 ? '✅ 全部通过' : '❌ 失败 ' + fails + ' 项'));
  await b.close();
  process.exit(fails === 0 ? 0 : 1);
})();
