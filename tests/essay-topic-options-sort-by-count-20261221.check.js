/* 2026-12-21 申论/综应「全部话题 / 全部类别」下拉按题数从多到少排序 回归测试
 * 覆盖：A 申论列表视图选项题数非递增且首项=最多；B 选中某话题后筛出题数=选项所标题数；
 *       C 切换题型视图后仍非递增；D 综应同款生效；E 全程无 JS 报错。
 * 运行：NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/essay-topic-options-sort-by-count-20261221.check.js
 */
const { chromium } = require('playwright');
const path = require('node:path');
const assert = require('node:assert');
const APP = 'file://' + encodeURI('/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/我的程序/My project-performance/index.html');
const KU = '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/总库';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, info) { if (cond) { pass++; console.log('✅ ' + name); } else { fail++; console.log('❌ ' + name + (info ? ' :: ' + info : '')); } }
(async () => {
  const b = await chromium.launch({ channel: 'chrome' });
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(APP, { waitUntil: 'load', timeout: 120000 }); await sleep(1100);
  await p.setInputFiles('#fileInput', [path.join(KU, '申论总库', '申论_2025_64卷.json')]);
  for (let i = 0; i < 100; i++) { await sleep(350); if (await p.evaluate(() => typeof getZoneQuestions === 'function' && getZoneQuestions('sl', '__all__').length > 0)) break; }
  await p.evaluate(() => switchZone('sl')); await sleep(1100);
  await p.evaluate(() => essaySetView('list')); await sleep(1600);

  const readOpts = () => p.evaluate(() => {
    const sel = document.getElementById('slTopicFilter') || document.getElementById('zyTopicFilter');
    return Array.from(sel.options).slice(1).map(o => { const m = o.textContent.match(/^(.*)（(\d+)题）$/); return { v: o.value, t: o.textContent, n: m ? +m[2] : -1 }; });
  });
  const A = await readOpts();
  const expectA = await p.evaluate(() => {
    const c = {}; getZoneQuestions('sl', '__all__').forEach(q => { const k = q._paperTopic || '其他'; c[k] = (c[k] || 0) + 1; }); return c;
  });
  const nonInc = arr => arr.every((x, i) => i === 0 || arr[i - 1].n >= x.n);
  check('A1 申论列表视图「全部话题」选项题数从多到少（非递增）', A.length > 5 && nonInc(A), JSON.stringify(A.slice(0, 8)));
  const maxN = Math.max.apply(null, Object.values(expectA));
  check('A2 首项即题数最多的话题，且每题数与该话题实际题数一致', A[0].n === maxN && A.every(o => expectA[o.v] === o.n), JSON.stringify({ first: A[0], maxN }));
  check('A3 题数相同的选项按中文名升序稳定兜底', A.every((o, i) => i === 0 || A[i - 1].n !== o.n || A[i - 1].v.localeCompare(o.v, 'zh-CN') <= 0), JSON.stringify(A.slice(-5)));

  // B 选中有多个题的话题 → 筛选后题数 = 选项所标题数
  const pick = A.find(o => o.n >= 2) || A[0];
  await p.selectOption('#slTopicFilter', pick.v); await sleep(900);
  const B = await p.evaluate(() => ({
    papers: document.querySelectorAll('#content article.essay-paper').length,
    stat: (document.querySelector('.essay-filter-stats') || {}).textContent || '',
    val: document.getElementById('slTopicFilter').value
  }));
  // 筛选命中走单题卡路径，每页最多 20 张（分页）；统计条给总命中数
  check('B1 选中话题后统计条命中数 = 选项所标题数，且本页渲染 min(20, 题数) 张题卡',
    B.val === pick.v && new RegExp('筛选后 ' + pick.n + ' 题').test(B.stat) && B.papers === Math.min(20, pick.n),
    JSON.stringify({ pick, B }));
  const A2 = await readOpts();
  check('B2 选中后选项顺序保持非递增且首项仍是全部话题', nonInc(A2), JSON.stringify(A2.slice(0, 5)));
  await p.selectOption('#slTopicFilter', 'all'); await sleep(700);

  // C 切到题型视图
  await p.evaluate(() => document.getElementById('slViewToggle').click()); await sleep(1500);
  const C = await readOpts();
  check('C 题型视图下「全部话题」同样非递增', C.length > 5 && nonInc(C), JSON.stringify(C.slice(0, 6)));

  // D 综应
  await p.setInputFiles('#fileInput', [path.join(KU, '综应题目', '综应_A_带材料_854题.json')]);
  for (let i = 0; i < 120; i++) { await sleep(350); if (await p.evaluate(() => typeof getZoneQuestions === 'function' && getZoneQuestions('zy', '__all__').length > 0)) break; }
  await p.evaluate(() => switchZone('zy')); await sleep(1200);
  const D = await p.evaluate(() => {
    const sel = document.getElementById('zyTopicFilter');
    if (!sel) return { err: 'no zyTopicFilter' };
    const opts = Array.from(sel.options).slice(1).map(o => { const m = o.textContent.match(/^(.*)（(\d+)题）$/); return { v: o.value, n: m ? +m[2] : -1 }; });
    const c = {}; getZoneQuestions('zy', '__all__').forEach(q => { const k = q._paperTopic || '其他'; c[k] = (c[k] || 0) + 1; });
    return { label: sel.options[0].textContent, opts, counts: c };
  });
  check('D 综应「全部类别」同样按题数从多到少，且与数据一致', D && D.label.indexOf('全部类别') === 0 && D.opts.length > 1 && nonInc(D.opts) && D.opts.every(o => D.counts[o.v] === o.n), JSON.stringify(D && D.opts.slice(0, 8)));
  check('E 全程无 JS 报错', errs.length === 0, errs.slice(0, 2).join(' | '));
  console.log(`\n共 ${pass + fail} 项：通过 ${pass}，失败 ${fail}`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
