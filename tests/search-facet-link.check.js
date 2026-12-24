/**
 * 回归：搜索关键词后，筛选下拉是否跟着「搜索结果」走 —— 2026-11-26
 *
 * 用户问题：搜了关键词之后，筛选里显示的是不是「当前关键词对应的题型」？
 *
 * 结论（本次实测确认，非改动）：是。三级题型（模块 / 二级题型 / 三级细分）的
 *   ① 选项集合 = getFilterBaseQuestions()（含搜索词、年份、地区、来源，不含做题状态）
 *   ② 后面的 (N题) = getFilterCountBaseQuestions()（再加做题状态 / 正确率区间）
 * 两条都走 getFiltered 同一套判定，所以搜索后 0 题的题型不会出现，各题型题数相加 == 搜索结果总数。
 *
 * 断言：
 *   A 搜索前：模块题数之和 == 分区总数
 *   B 搜索后：模块 / 二级 / 三级都收缩，且各自题数之和 == 搜索结果数
 *   C 搜索后：不再出现 (0题) 的模块
 *   D 换关键词：再次收缩且仍自洽
 *   E 清空搜索：完整恢复
 *   F 先选题型再搜索：不会卡成「0 题但筛选未退回」；保留筛选时列表必须全属该题型
 *   G 全程无 JS 报错
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/search-facet-link.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/2800题_官方分类版/2800题_合并.json';
const TMP = path.join(os.tmpdir(), 'search-facet-link-test');

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function waitFor(fn, timeout = 20000, interval = 200) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (await fn()) return true;
    await sleep(interval);
  }
  return false;
}

function buildFixture() {
  if (!fs.existsSync(SRC)) return null;
  const src = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  /* 必须跨模块取样：只取前 400 题会全落在同一个 bigCategory 里，
     「模块下拉随搜索收缩」这条就永远验不出来（第一次跑就踩了）。 */
  const byCat = {};
  src.questions.forEach(q => {
    const c = q.bigCategory || '其他';
    (byCat[c] = byCat[c] || []).push(q);
  });
  const out = [];
  Object.keys(byCat).forEach(c => { byCat[c].slice(0, 90).forEach(q => out.push(q)); });
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, '行测_搜索筛选联动测试.json');
  fs.writeFileSync(file, JSON.stringify({ name: '行测_搜索筛选联动测试', questionCount: out.length, questions: out }));
  return file;
}

(async () => {
  const fixture = buildFixture();
  if (!fixture) { console.error('源题库不存在：' + SRC); process.exit(2); }

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));

  /* 抓三张下拉：选项数、题数之和、是否出现 0 题项，以及当前列表条数 */
  const snap = () => p.evaluate(() => {
    const read = id => {
      const s = document.getElementById(id);
      if (!s) return { n: 0, sum: 0, zero: 0, items: [] };
      const items = [...s.options].filter(o => o.value !== 'all').map(o => {
        const m = o.textContent.match(/[（(](\d+)题/);
        return { v: o.value, c: m ? +m[1] : null };
      });
      return {
        n: items.length,
        sum: items.reduce((a, o) => a + (o.c || 0), 0),
        zero: items.filter(o => o.c === 0).length,
        items
      };
    };
    return {
      kw: filterState.search || '',
      listTotal: getFiltered(true).length,
      module: read('moduleFilter'),
      sub: read('subTypeFilter'),
      leaf: read('leafTypeFilter')
    };
  });

  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1500);
  await p.evaluate(() => switchZone('gk'));
  await sleep(600);
  await p.setInputFiles('#fileInput', [fixture]);
  await waitFor(async () => (await p.evaluate(() => getZoneQuestions('gk', '__all__').length)) >= 300);
  await p.evaluate(() => switchZone('gk'));
  await sleep(2000);

  /* ---------------- A 搜索前 ---------------- */
  const before = await snap();
  console.log('  搜索前：列表 ' + before.listTotal + ' / 模块 ' + before.module.n +
    '（和 ' + before.module.sum + '）二级 ' + before.sub.n + ' 三级 ' + before.leaf.n);
  check('A1 模块题数之和 == 分区总数', before.module.sum === before.listTotal,
    before.module.sum + ' / ' + before.listTotal);
  check('A2 二级题型题数之和 == 分区总数', before.sub.sum === before.listTotal,
    before.sub.sum + ' / ' + before.listTotal);
  check('A3 三级细分题数之和 == 分区总数', before.leaf.sum === before.listTotal,
    before.leaf.sum + ' / ' + before.listTotal);

  /* ---------------- B 搜索后 ---------------- */
  await p.fill('#searchBox', '行政');
  await p.click('#searchBtn');
  await sleep(1600);
  const s1 = await snap();
  console.log('  搜「行政」：列表 ' + s1.listTotal + ' / 模块 ' + s1.module.n +
    '（和 ' + s1.module.sum + '）二级 ' + s1.sub.n + ' 三级 ' + s1.leaf.n);
  check('B1 搜索后列表条数变小（真的搜到了）',
    s1.listTotal > 0 && s1.listTotal < before.listTotal, s1.listTotal);
  check('B2 模块选项随搜索收缩', s1.module.n < before.module.n,
    before.module.n + ' → ' + s1.module.n);
  check('B3 二级题型选项随搜索收缩', s1.sub.n < before.sub.n, before.sub.n + ' → ' + s1.sub.n);
  check('B4 三级细分选项随搜索收缩', s1.leaf.n < before.leaf.n, before.leaf.n + ' → ' + s1.leaf.n);
  check('B5 搜索后模块题数之和 == 搜索结果数', s1.module.sum === s1.listTotal,
    s1.module.sum + ' / ' + s1.listTotal);
  check('B6 搜索后二级题数之和 == 搜索结果数', s1.sub.sum === s1.listTotal,
    s1.sub.sum + ' / ' + s1.listTotal);
  check('B7 搜索后三级题数之和 == 搜索结果数', s1.leaf.sum === s1.listTotal,
    s1.leaf.sum + ' / ' + s1.listTotal);

  /* ---------------- C 不出现 0 题项 ---------------- */
  check('C1 模块下拉没有 (0题) 项', s1.module.zero === 0, s1.module.zero);
  check('C2 二级题型没有 (0题) 项', s1.sub.zero === 0, s1.sub.zero);
  check('C3 三级细分没有 (0题) 项', s1.leaf.zero === 0, s1.leaf.zero);

  /* ---------------- D 换关键词 ---------------- */
  await p.fill('#searchBox', '逻辑');
  await p.click('#searchBtn');
  await sleep(1600);
  const s2 = await snap();
  console.log('  搜「逻辑」：列表 ' + s2.listTotal + ' / 模块 ' + s2.module.n +
    '（和 ' + s2.module.sum + '）二级 ' + s2.sub.n);
  check('D1 换词后模块题数之和仍 == 搜索结果数', s2.module.sum === s2.listTotal,
    s2.module.sum + ' / ' + s2.listTotal);
  check('D2 换词后模块题数之和 == 二级题数之和', s2.module.sum === s2.sub.sum,
    s2.module.sum + ' / ' + s2.sub.sum);
  check('D3 换词后仍无 (0题) 模块', s2.module.zero === 0, s2.module.zero);

  /* ---------------- E 清空搜索恢复 ---------------- */
  await p.fill('#searchBox', '');
  await sleep(1400);
  const back = await snap();
  console.log('  清空后：列表 ' + back.listTotal + ' / 模块 ' + back.module.n);
  check('E1 清空后列表恢复', back.listTotal === before.listTotal,
    back.listTotal + ' / ' + before.listTotal);
  check('E2 清空后模块选项数恢复', back.module.n === before.module.n,
    back.module.n + ' / ' + before.module.n);
  check('E3 清空后模块题数之和恢复', back.module.sum === before.module.sum,
    back.module.sum + ' / ' + before.module.sum);

  /* ---------------- F 先选题型再搜索 ---------------- */
  const pick = await p.evaluate(() => {
    const s = document.getElementById('subTypeFilter');
    const opt = [...s.options].find(o => o.value !== 'all');
    return opt ? { v: opt.value, t: opt.textContent } : null;
  });
  if (pick) {
    await p.evaluate(v => {
      const s = document.getElementById('subTypeFilter');
      s.value = v;
      s.dispatchEvent(new Event('change', { bubbles: true }));
    }, pick.v);
    await sleep(1200);
    /* 搜一个在该题型里几乎不会出现、但题库里确实有的词（法律类常识题） */
    await p.fill('#searchBox', '法律');
    await sleep(1600);
    const f = await p.evaluate(() => {
      const list = getFiltered(true);
      const sub = filterState.subType;
      const allMatch = sub === 'all' ? true : list.every(q => (q.subCategory || q.subType || '') === sub);
      return {
        sub, module: filterState.module, listTotal: list.length,
        allMatch,
        zero: [...document.getElementById('subTypeFilter').options]
          .filter(o => o.value !== 'all')
          .filter(o => /[（(]0题/.test(o.textContent)).length
      };
    });
    const noDeadEnd = !(f.listTotal === 0 && (f.sub !== 'all' || f.module !== 'all'));
    console.log('  先选「' + pick.v + '」再搜「法律」：' + JSON.stringify(f));
    check('F1 选着题型搜索不会卡成「0 题且筛选未退回」的矛盾态', noDeadEnd,
      '列表 ' + f.listTotal + ' / sub=' + f.sub + ' module=' + f.module);
    check('F2 题型筛选若被保留，列表里必须全是该题型', f.allMatch === true,
      'sub=' + f.sub + ' allMatch=' + f.allMatch);
    check('F3 搜索后下拉里不出现 (0题) 题型', f.zero === 0, f.zero);
  }

  /* ---------------- G ---------------- */
  check('G1 全程无 JS 报错', errs.length === 0, errs.join(' | '));

  const shot = path.join(__dirname, '..', 'docs', '20261126-搜索后题型联动.png');
  await p.evaluate(() => document.getElementById('filterBar').scrollIntoView({ block: 'center' }));
  await sleep(400);
  await p.screenshot({ path: shot });

  await b.close();
  console.log(fails === 0 ? '\n全部通过' : '\n失败 ' + fails + ' 项');
  process.exit(fails === 0 ? 0 : 1);
})();
