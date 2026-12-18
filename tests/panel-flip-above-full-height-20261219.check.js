/**
 * 回归：触发格在屏幕下半部时，筛选面板翻到上方并完整显示（不再被压成 1~3 行）
 * 2026-12-19b 修复：qfPlacePanel 先算期望高度，下方放不下且上方空间更大（或下方不足 200px）
 * 就翻到上方；原先先按 spaceBelow 压矮 maxH，压完永远不越界 → 永不翻上。
 *
 * 复现基准（390×844，来源面板含 21 个来源，完整高度 440）：
 *   修复前 触发格顶 480/520/560 → 面板高 320/280/240，列表可视 168/128/88px（1~3 项）；
 *   修复后 同位置 → 面板高 440，列表可视 288px，面板底边在触发格顶上方 ≥4px。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/panel-flip-above-full-height-20261219.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const os = require('node:os');
const APP = 'file://' + encodeURI(require('node:path').join(__dirname, '..', 'index.html'));
const SRC = '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/总库/行测总库/资料分析_6410题.json';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};

function buildFixture() {
  if (!fs.existsSync(SRC)) return null;
  const d = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const cnt = {}, picks = [];
  for (const q of d.questions || []) {
    const exam = String(q.source || '').replace(/第\d+题.*$/, '');
    if (!exam) continue;
    if ((cnt[exam] = (cnt[exam] || 0)) < 2) {
      cnt[exam]++;
      const c = JSON.parse(JSON.stringify(q));
      c._zone = 'gk';
      if (!c.bigCategory) c.bigCategory = '资料分析';
      picks.push(c);
    }
  }
  if (picks.length < 40) return null;
  const f = `${os.tmpdir()}/行测_面板翻上回归.json`;
  fs.writeFileSync(f, JSON.stringify({ name: '面板翻上回归', questionCount: picks.length, questions: picks }));
  return f;
}

(async () => {
  const fixture = buildFixture();
  if (!fixture) { console.error('源题库不存在或题目不足：' + SRC); process.exit(2); }
  const b = await chromium.launch({ channel: 'chrome' });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { await d.dismiss(); });
  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.setInputFiles('#fileInput', [fixture]);
  for (let i = 0; i < 90; i++) {
    await sleep(400);
    if (await p.evaluate(() => typeof getZoneQuestions === 'function' && getZoneQuestions('gk', '__all__').length >= 40)) break;
  }
  await p.evaluate(() => { try { localStorage.removeItem('src_search_history_v1'); } catch (e) {} switchZone('gk'); });
  await sleep(1200);
  await p.evaluate(() => window.scrollTo(0, 0)); await sleep(600);
  const docTop = await p.evaluate(() => document.getElementById('filterBar').getBoundingClientRect().top + scrollY);

  const closeAll = async () => { await p.evaluate(() => qfCloseAllPanels()); await sleep(220); };
  const readPanel = pid => p.evaluate(pid => {
    const pn = document.getElementById(pid);
    if (!pn || !pn.classList.contains('open')) return { open: false };
    const pr = pn.getBoundingClientRect();
    const list = pn.querySelector('.qf-slist');
    const lr = list ? list.getBoundingClientRect() : null;
    return {
      open: true, vw: innerWidth, vh: innerHeight,
      pT: Math.round(pr.top), pB: Math.round(pr.bottom), pH: Math.round(pr.height),
      maxH: parseFloat(pn.style.maxHeight) || 0,
      sH: list ? Math.round(lr.height) : null, sSH: list ? list.scrollHeight : null,
      foot: !!pn.querySelector('.qf-foot .qf-done')
    };
  }, pid);
  const trigRect = sel => p.evaluate(sel => {
    const r = document.querySelector(sel).getBoundingClientRect();
    return { tL: Math.round(r.left), tT: Math.round(r.top), tB: Math.round(r.bottom), x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, sel);

  /* ① 手机：来源面板在各下半屏位置 → 翻到上方、完整 440 高、不遮触发格 */
  for (const targetY of [480, 520, 560]) {
    await p.evaluate(v => window.scrollTo(0, v), Math.round(docTop + 30 - targetY)); await sleep(600);
    const t = await trigRect('#sourceFilter');
    await p.mouse.click(t.x, t.y); await sleep(600);
    const m = await readPanel('qfSourcePanel');
    const topEl = await p.evaluate(([x, y]) => { const el = document.elementFromPoint(x, y); return el ? (el.closest('#qfSourcePanel') ? 'panel' : (el.id || el.closest('.filter-bar') ? 'bar' : el.tagName)) : 'none'; }, [t.x, t.y]);
    check(`① 触发格顶 ${targetY}（实测 ${t.tT}）：来源面板翻到上方完整显示（pT=${m.pT} pB=${m.pB} pH=${m.pH} 列表可视 ${m.sH}px）`,
      m.open && m.pH === 440 && m.maxH === 440 && m.pT >= 12 && m.pB <= t.tT - 4 && m.sH >= 280 && m.foot && topEl !== 'panel',
      JSON.stringify({ t, m, topEl }));
    await closeAll();
  }

  /* ② 手机：年份面板在下半屏同样翻上完整显示 */
  await p.evaluate(v => window.scrollTo(0, v), Math.round(docTop + 30 - 520)); await sleep(600);
  const ty = await trigRect('#yearFilter');
  await p.mouse.click(ty.x, ty.y); await sleep(600);
  const my = await readPanel('qfPanel');
  check('② 年份面板 @520：翻到上方完整高度（pH=' + my.pH + '，pB=' + my.pB + ' ≤ 格顶 ' + ty.tT + '−4）',
    my.open && my.pH === 440 && my.pB <= ty.tT - 4 && my.pT >= 12, JSON.stringify({ ty, my }));
  await closeAll();

  /* ③ 手机：吸顶展开（面板在格子下方空间充足）→ 仍留在下方，不误翻 */
  await p.evaluate(() => window.scrollTo(0, 1400)); await sleep(600);
  const needOpen = await p.evaluate(() => document.body.classList.contains('fb-docked') && !document.body.classList.contains('fb-open'));
  if (needOpen) { await p.evaluate(() => document.getElementById('fbDockToggle').click()); await sleep(450); }
  const ts = await trigRect('#sourceFilter');
  await p.mouse.click(ts.x, ts.y); await sleep(600);
  const ms = await readPanel('qfSourcePanel');
  check('③ 吸顶态顶部：下方放得下 → 仍贴在格子下方完整显示（pT=' + ms.pT + ' = 格底 ' + ts.tB + '+6，pH=' + ms.pH + '）',
    ms.open && ms.pT === ts.tB + 6 && ms.pH === 440, JSON.stringify({ ts, ms }));
  await closeAll();

  /* ④ 桌面：滚动 0 栏在底部仍翻上；吸顶后仍在下（口径未变） */
  await p.setViewportSize({ width: 1100, height: 900 }); await sleep(600);
  await p.evaluate(() => window.scrollTo(0, 0)); await sleep(600);
  const dy = await trigRect('#yearFilter');
  await p.mouse.click(dy.x, dy.y); await sleep(600);
  const dm = await readPanel('qfPanel');
  check('④ 桌面 1100×900 滚动 0：年份面板翻到格子上方（pH=' + dm.pH + '，pB=' + dm.pB + ' ≤ ' + dy.tT + '−4）',
    dm.open && dm.pH === 380 && dm.pB <= dy.tT - 4 && dm.pT >= 12, JSON.stringify({ dy, dm }));
  await closeAll();
  await p.evaluate(() => window.scrollTo(0, 1400)); await sleep(700);
  if (await p.evaluate(() => document.body.classList.contains('fb-docked') && !document.body.classList.contains('fb-open'))) {
    await p.evaluate(() => document.getElementById('fbDockToggle').click()); await sleep(450);
  }
  const ds = await trigRect('#sourceFilter');
  await p.mouse.click(ds.x, ds.y); await sleep(600);
  const dms = await readPanel('qfSourcePanel');
  check('④b 桌面吸顶态：来源面板仍在格子下方（pT=' + dms.pT + ' = 格底 ' + ds.tB + '+6）',
    dms.open && dms.pT === ds.tB + 6, JSON.stringify({ ds, dms }));

  check('⑤ 页面无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(fails === 0 ? '\n全部通过' : `\n失败 ${fails} 项`);
  await b.close();
  process.exit(fails ? 1 : 0);
})();
