/**
 * 回归：① 来源筛选支持多选 ② 地区「省考」聚合不再混入事业单位卷 —— 2026-12-01
 *
 * 背景：
 *   ① 用户要求来源可以像年份/地区一样多选。数据模型与年份/地区一致：
 *      filterState.source 存逗号分隔集合，'all'=不筛选；匹配仍是包含匹配。
 *   ② mk/gk 分区混有事业单位/职测模考卷（实测 粉笔模考 7,495+1,972 题），
 *      旧口径「省考 = 除国考以外」把它们全吸进省考（用户实测：点省考出现事业单位考试）。
 *      修复：省考排除事业单位卷；新增「事业单位」聚合项（混有国考卷的分区才出现）。
 *
 * 夹具：3 个来源 15 题，导入 gk 分区（文件名含「行测」→ gk）：
 *      国考卷 6 题 / 省考卷(江苏B卷) 5 题 / 事业单位卷 4 题。
 *
 * 断言：
 *   ① 地区选项含「事业单位」，计数：国考6 / 省考5 / 事业单位4 / 江苏5 / 地区未知4；
 *      非聚合项相加 == 15；
 *   ② 点「省考」→ 5 题（事业单位 4 题不再混入）；点「事业单位」→ 4 题；点「国考」→ 6 题；
 *   ③ 省考下来源面板不出现事业单位卷（sourceMatchesProvince 同口径）；
 *   ④ 来源面板：点两项 → 并集 11 题、摘要「已选2个来源」；再点第三项 → 15；
 *      取消一项 → 9；点「全部来源」→ 15、source=all；全程面板保持打开；
 *   ⑤ 无 JS 运行时报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/source-multi-and-sydw.check.js
 */
const { chromium } = require('playwright-core');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

const SRC_A = '2026年国考第四十三季行测模考大赛（地市级）';
const SRC_B = '2026下半年省考第三十六季行测模考大赛（江苏B卷）';
const SRC_C = '2025年上半年事业单位联考E类职测模考大赛（第二季）';
const N = { A: 6, B: 5, C: 4 };

function buildFixture() {
  const qs = [];
  const mk = (tpl, n) => {
    for (let i = 1; i <= n; i++) {
      qs.push({
        id: 'flt' + qs.length,
        content: tpl + '测试第' + i + '题：下列说法正确的是？',
        options: ['甲', '乙', '丙', '丁'],
        answer: 'A',
        type: 1,
        source: tpl + '第' + i + '题'
      });
    }
  };
  mk(SRC_A, N.A); mk(SRC_B, N.B); mk(SRC_C, N.C);
  const file = { questions: qs };
  const fp = path.join(os.tmpdir(), '行测真题_来源多选测试.json');
  fs.writeFileSync(fp, JSON.stringify(file));
  return fp;
}

(async () => {
  const fixture = buildFixture();
  const b = await chromium.launch({ channel: 'chrome', headless: true });
  const p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.setInputFiles('#fileInput', [fixture]);
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    if (await p.evaluate(() => !!(index.gk && index.gk.length))) break;
  }
  const loaded = await p.evaluate(() => index.gk.length);
  check('夹具已导入 gk 分区', loaded === 1, String(loaded));
  await p.evaluate(() => switchZone('gk'));
  await sleep(1500);

  const listCount = () => p.evaluate(() => {
    const m = String(document.body.innerText).match(/共\s*([\d,]+)\s*题/);
    return m ? Number(m[1].replace(/,/g, '')) : 0;
  });
  const readProv = () => p.evaluate(() => {
    const sel = document.getElementById('provinceFilter');
    const map = {};
    Array.prototype.slice.call(sel.options).forEach(o => {
      const m = String(o.textContent).match(/\((\d+)题\)/);
      map[o.value] = m ? Number(m[1]) : -1;
    });
    return { values: Array.prototype.slice.call(sel.options).map(o => o.value), map };
  });
  const setSel = (id, v) => p.evaluate(([i, val]) => {
    const s = document.getElementById(i); s.value = val; s.dispatchEvent(new Event('change'));
  }, [id, v]);

  // ---------- ① 地区选项与计数 ----------
  const prov = await readProv();
  console.log('  地区选项:', JSON.stringify(prov.values));
  check('① 地区选项含「事业单位」', prov.values.includes('事业单位'));
  check('① 国考 = 6', prov.map['国考'] === N.A, String(prov.map['国考']));
  check('① 省考 = 5（事业单位 4 题不再混入）', prov.map['省考'] === N.B, String(prov.map['省考']));
  check('① 事业单位 = 4', prov.map['事业单位'] === N.C, String(prov.map['事业单位']));
  check('① 江苏 = 5', prov.map['江苏'] === N.B, String(prov.map['江苏']));
  check('① 地区未知 = 4', prov.map['地区未知'] === N.C, String(prov.map['地区未知']));
  const sum = prov.values.filter(v => v !== 'all' && v !== '省考' && v !== '事业单位')
    .reduce((a, v) => a + prov.map[v], 0);
  check('① 非聚合项相加 == 15', sum === 15, String(sum));

  // ---------- ② 点聚合项 ----------
  const provCases = [['省考', N.B], ['事业单位', N.C], ['国考', N.A]];
  for (const [v, want] of provCases) {
    await setSel('provinceFilter', v);
    await sleep(700);
    const n = await listCount();
    check('② 点「' + v + '」→ ' + want + ' 题', n === want, String(n));
  }
  await setSel('provinceFilter', 'all');
  await sleep(600);

  // ---------- ③ 省考下来源面板不含事业单位卷 ----------
  await setSel('provinceFilter', '省考');
  await sleep(600);
  const srcUnderShengkao = await p.evaluate(() => {
    const inp = document.getElementById('sourceFilter');
    const r = inp.getBoundingClientRect();
    inp.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: r.left + 10, clientY: r.top + 10 }));
    document.getElementById('filterBar').dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.left + 10, clientY: r.top + 10 }));
    return document.querySelector('#qfSourcePanel.open') ? 'open' : 'closed';
  });
  await sleep(400);
  const srcList = await p.evaluate(() =>
    [...document.querySelectorAll('#qfSourcePanel.open .qf-opt')].map(x => x.getAttribute('data-v') || '')
  );
  check('③ 省考下来源面板已打开', srcUnderShengkao === 'open', srcUnderShengkao);
  check('③ 面板含省考卷', srcList.includes(SRC_B), JSON.stringify(srcList));
  check('③ 面板不含事业单位卷', !srcList.includes(SRC_C), JSON.stringify(srcList));
  await p.keyboard.press('Escape');
  await sleep(300);
  await setSel('provinceFilter', 'all');
  await sleep(600);

  // ---------- ④ 来源多选 ----------
  const openPanel = () => p.evaluate(() => {
    const inp = document.getElementById('sourceFilter');
    const r = inp.getBoundingClientRect();
    document.getElementById('filterBar').dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.left + 10, clientY: r.top + 10 }));
  });
  const clickSrc = v => p.evaluate(v => {
    const o = [...document.querySelectorAll('#qfSourcePanel.open .qf-opt')].find(x => x.getAttribute('data-v') === v);
    if (o) o.click();
  }, v);
  const panelInfo = () => p.evaluate(() => ({
    open: !!document.querySelector('#qfSourcePanel.open'),
    src: filterState.source,
    val: document.getElementById('sourceFilter').value,
    n: getFiltered().length
  }));

  await openPanel();
  await sleep(400);
  let st = await panelInfo();
  check('④ 来源面板打开', st.open === true && st.src === 'all' && st.n === 15, JSON.stringify(st));

  await clickSrc(SRC_A); await sleep(600);
  st = await panelInfo();
  check('④ 点国考卷 → 6 题、面板保持打开', st.src === SRC_A && st.n === N.A && st.open, JSON.stringify(st));

  await clickSrc(SRC_B); await sleep(600);
  st = await panelInfo();
  check('④ 加勾省考卷 → 并集 11 题', st.src === SRC_A + ',' + SRC_B && st.n === N.A + N.B, JSON.stringify(st));
  check('④ 摘要「已选2个来源」', st.val === '已选2个来源', st.val);

  await clickSrc(SRC_C); await sleep(600);
  st = await panelInfo();
  check('④ 三项全选 → 15 题', st.src === [SRC_A, SRC_B, SRC_C].join(',') && st.n === 15, JSON.stringify(st));

  await clickSrc(SRC_A); await sleep(600);
  st = await panelInfo();
  check('④ 取消国考卷 → 9 题', st.src === SRC_B + ',' + SRC_C && st.n === N.B + N.C, JSON.stringify(st));
  check('④ 摘要「已选2个来源」', st.val === '已选2个来源', st.val);

  await clickSrc(''); await sleep(600);
  st = await panelInfo();
  check('④ 点「全部来源」→ 清空、15 题、输入框空',
    st.src === 'all' && st.n === 15 && st.val === '', JSON.stringify(st));

  // 关闭面板（点空白处）
  await p.keyboard.press('Escape');
  await sleep(300);

  // ---------- ⑤ 无 JS 报错 ----------
  check('⑤ 无 JS 运行时报错', errs.length === 0, errs.slice(0, 3).join(' ;; '));

  await b.close();
  console.log(fails === 0 ? '\n🎉 全部通过' : '\n💥 ' + fails + ' 项未通过');
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
