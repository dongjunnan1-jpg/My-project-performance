/**
 * 回归：地区筛选新增「地区未知」，让「省考」的题数能和各地区相加对上 —— 2026-11-27
 *
 * 用户反馈：地区面板里「省考 5757题」，但把下面各省相加只有 5682，差 75 题。
 *
 * 原因（已核实）：省考 = 全部 - 国考；其中 source 读不出地区、又不属于国考的题
 *   既算进省考，又没有对应的省份行，所以相加永远差一截。
 * 修法：单列「地区未知」一行，口径与省考一致（qzProv === ''）。
 *
 * 断言：
 *   A. 地区下拉出现「地区未知 (N题)」，N > 0；
 *   B. 各省相加 + 地区未知 == 省考（账能对上）；
 *   C. 省考 + 国考 == 全部题数；
 *   D. 选「地区未知」后列表题数 == 标注题数，且列表里每题 qzProv 都是 ''；
 *   E. 多选面板里也有这一行；
 *   F. 无国考卷的分区（事业单位）不显示「省考」，但仍显示「地区未知」；无此类题时不显示；
 *   G. 全程无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/province-unknown-row.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/2800题_官方分类版/2800题_合并.json';
const TMP = path.join(os.tmpdir(), 'province-unknown-test');

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

// 造一批「来源写不出地区」的题（source 里不含任何省名/国考字样），
// 保证这一行一定有数，且能在本地复现用户的 5757 vs 5682 现象。
function buildFixture() {
  if (!fs.existsSync(SRC)) return null;
  const src = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const pick = (n, from) => src.questions.slice(from, from + n);
  const rows = [];
  pick(30, 0).forEach((q, i) => {
    const c = JSON.parse(JSON.stringify(q));
    c.source = '2026年公务员联考《行测》模拟卷第' + (i + 1) + '题';   // 无省名、无国考
    rows.push(c);
  });
  pick(20, 200).forEach((q, i) => {
    const c = JSON.parse(JSON.stringify(q));
    c.source = '2024年江苏省公务员录用考试《行测》题第' + (i + 1) + '题';
    rows.push(c);
  });
  pick(10, 400).forEach((q, i) => {
    const c = JSON.parse(JSON.stringify(q));
    c.source = '2024年国家公务员录用考试《行测》（副省）第' + (i + 1) + '题';
    rows.push(c);
  });
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, '行测_地区未知测试' + rows.length + '题.json');
  fs.writeFileSync(file, JSON.stringify({ name: '行测_地区未知测试', questionCount: rows.length, questions: rows }));
  return { file, unknown: 30, jiangsu: 20, gk: 10 };
}

const texts = p => p.evaluate(() => {
  const sel = document.getElementById('provinceFilter');
  const out = {};
  for (const o of sel.options) {
    if (o.value === 'all') continue;
    const m = String(o.textContent).match(/^(.*?)\s*\((\d+)题\)$/);
    out[o.value] = m ? { label: m[1].trim(), n: Number(m[2]) } : { label: String(o.textContent).trim(), n: null };
  }
  return out;
});

(async () => {
  const fx = buildFixture();
  if (!fx) { console.error('源题库不存在：' + SRC); process.exit(2); }

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { await d.dismiss(); });

  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.setInputFiles('#fileInput', [fx.file]);
  for (let i = 0; i < 60; i++) {
    await sleep(400);
    if (await p.evaluate(() => getZoneQuestions('gk', '__all__').length) >= 60) break;
  }
  await p.evaluate(() => switchZone('gk'));
  await sleep(1500);

  let t = await texts(p);
  console.log('  地区选项:', JSON.stringify(t));

  // —— A ——
  check('A1 出现「地区未知」一行', !!t['地区未知'], JSON.stringify(t['地区未知']));
  check('A2 地区未知题数 == fixture 里无地区的 30 题', t['地区未知'] && t['地区未知'].n === fx.unknown, t['地区未知'] && t['地区未知'].n);

  // —— B / C ——
  const provKeys = Object.keys(t).filter(k => k !== '省考' && k !== '国考' && k !== '地区未知');
  const sumProv = provKeys.reduce((s, k) => s + (t[k].n || 0), 0) + (t['地区未知'] ? t['地区未知'].n : 0);
  const shengkao = t['省考'] ? t['省考'].n : null;
  const guokao = t['国考'] ? t['国考'].n : 0;
  const total = await p.evaluate(() => getFiltered(true).length);
  check('B1 各省相加 + 地区未知 == 省考', sumProv === shengkao, sumProv + ' vs ' + shengkao);
  check('C1 省考 + 国考 == 全部题数', shengkao + guokao === total, shengkao + '+' + guokao + ' vs ' + total);

  // —— D：选中地区未知后列表题数与标注一致，且每题都无地区 ——
  await p.evaluate(() => {
    const sel = document.getElementById('provinceFilter');
    sel.value = '地区未知';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await sleep(900);
  const shown = await p.evaluate(() => {
    const meta = (document.getElementById('pageMeta').textContent || '');
    const m = meta.match(/共\s*(\d+)\s*题/);
    const bad = filteredQuestions.filter(q => {
      const pr = typeof qzProv === 'function' ? qzProv(q) : '';
      return pr !== '';
    }).length;
    return { n: m ? Number(m[1]) : null, nonEmpty: bad, listed: filteredQuestions.length };
  });
  check('D1 选中后列表题数 == 标数', shown.n === fx.unknown, shown.n + ' vs ' + fx.unknown);
  check('D2 选中后列表里没有带地区的题', shown.nonEmpty === 0, shown.nonEmpty + ' 题带地区');

  // 复位
  await p.evaluate(() => {
    const sel = document.getElementById('provinceFilter');
    sel.value = 'all';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await sleep(700);

  // —— E：多选面板里有这一行（真点一下地区格，靠坐标命中） ——
  const selPos = await p.evaluate(() => {
    const sel = document.getElementById('provinceFilter');
    sel.scrollIntoView({ block: 'center' });
    const r = sel.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), w: Math.round(r.width) };
  });
  await sleep(200);
  await p.mouse.click(selPos.x, selPos.y);
  await sleep(500);
  const panelRows = await p.evaluate(() => {
    const panel = document.getElementById('qpPanel');
    if (!panel) return null;
    return {
      open: panel.classList.contains('open'),
      rows: [...panel.querySelectorAll('.qf-opt')].map(el => el.textContent.replace(/\s+/g, ' ').trim())
    };
  });
  check('E0 地区多选面板已展开', !!panelRows && panelRows.open === true, 'w=' + selPos.w);
  check('E1 多选面板包含「地区未知」', !!panelRows && panelRows.rows.some(x => /地区未知/.test(x)),
        JSON.stringify(((panelRows && panelRows.rows) || []).slice(-4)));
  await p.keyboard.press('Escape');
  await sleep(300);

  // —— F：无国考的分区（事业单位）隐藏「省考」，但保留「地区未知」 ——
  const sy = await p.evaluate(() => {
    try { switchZone('sy'); } catch (e) { return null; }
    return null;
  });
  await sleep(1200);
  const tSy = await texts(p);
  const syHasGk = await p.evaluate(() => getZoneQuestions('sy', '__all__').some(q => qzProv(q) === '国考'));
  if (!syHasGk) {
    check('F1 无国考分区不显示「省考」', !tSy['省考'], JSON.stringify(tSy['省考']));
    const hasUnknownSy = await p.evaluate(() => getZoneQuestions('sy', '__all__').some(q => qzProv(q) === ''));
    check('F2 有未知地区题时才显示「地区未知」', !!tSy['地区未知'] === hasUnknownSy, '显示=' + !!tSy['地区未知'] + ' 有题=' + hasUnknownSy);
  } else {
    console.log('  （事业单位分区含国考卷，跳过 F）');
  }

  check('G1 无 JS 报错', errs.length === 0, errs.join(' | '));

  console.log('\n' + (fails === 0 ? '✅ 全部通过' : '❌ 失败 ' + fails + ' 项'));
  await b.close();
  process.exit(fails === 0 ? 0 : 1);
})();
