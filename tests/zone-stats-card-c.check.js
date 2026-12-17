/**
 * 分区统计「方案 C」回归 + AI 简化解析白底（2026-12-17）
 *
 * 背景：
 *   ① 用户反馈正确率/题数区夹在分区标签与模块按钮之间不协调 → 选定方案 C：
 *      一张白卡内「三格题数 + 右侧环形正确率」，与上下卡片同 14px 圆角。
 *   ② 用户要求「简化解析」结果块背景由紫色渐变改为白色，其余强调色不动。
 *
 * 断言：
 *   A 结构：单卡 #zoneStats、3 个 .zs-cell（内联 SVG 图标 data-ico）、环形 #zoneRing + #zoneAccuracy + 副标签
 *   B 数值：总数/已做/正确写纯数字，正确率 xx.x%，副标签 正确/已做，环形 --acc 同步
 *   C 版式（390）：卡片白底 14px 圆角、与上方标签/下方模块条同宽、不溢出，数字不被截断、高度紧凑
 *   D 桌面（1280）：卡片限宽 640 居中
 *   E 面试（ms）：只保留总题数（zs-solo，已做/正确/环隐藏）
 *   F 申论（sl，essay-zone）：同样折叠为仅总题数
 *   G 皮肤：暗夜/护眼卡片底色正确且数字对比度 ≥4.5
 *   H AI 简化解析：浅色背景纯白 rgb(255,255,255)、无渐变、无紫边（改 1px 中性浅灰描边）、高亮底色不变；暗夜仍为 #1e293b
 *   C6 环内百分比（59.7% / 100.0%）完整落在白孔内（2026-12-17b 用户反馈被圆环压住）
 *   Z 全程无 JS 报错
 */
const { chromium } = require('playwright');
const path = require('node:path');

const APP = 'file://' + encodeURI(path.join(process.cwd(), 'index.html'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
function check(name, ok, info) {
  results.push({ name, ok });
  console.log((ok ? '  ok   ' : '  FAIL ') + name + (info !== undefined && !ok ? '  → ' + JSON.stringify(info) : ''));
}

const SETUP = async () => {
  const mk = (i) => ({ content: '题' + i, options: [{ text: 'A' }, { text: 'B' }, { text: 'C' }, { text: 'D' }], correctAnswer: 'A', bigCategory: '常识判断', subType: '常识判断', leafCategory: '常识判断' });
  const qs = []; for (let i = 0; i < 10; i++) qs.push(mk(i));
  const answered = {};
  // 4 题作答：q0 q1 q2 对（A），q3 错（B）→ 已做 4、正确 3、正确率 75.0%
  answered['ff_test_q0'] = 'A'; answered['ff_test_q1'] = 'A'; answered['ff_test_q2'] = 'A'; answered['ff_test_q3'] = 'B';
  db.gk = { f_test: { id: 'f_test', fileName: '统计测试.题库', zone: 'gk', module: '常识判断', questions: qs, answered } };
  index.gk = [];
  _prepFiles.gk = {};
  try { dropSnapshot(); } catch (e) {}
  _snap.arr = null; _snap.zone = null; _snap.epoch = -1; _snap.fileCount = -1;
  _gfbMemo.sig = null; _gfbMemo.arr = null; _gfcMemo.sig = null; _gfcMemo.arr = null;
  activeZone = 'gk'; activeFile = '__all__';
  try { renderZoneTabs(); } catch (e) {}
  try { renderModuleBar(); } catch (e) {}
  try { renderZoneStats(); } catch (e) {}
  await new Promise(r => setTimeout(r, 150));
  return true;
};

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });

  // ---------- 390 手机 ----------
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(String(e && e.message || e)));
  await p.goto(APP, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await p.waitForFunction(() => typeof renderZoneStats === 'function', { timeout: 60000 });
  // 等启动初始化（含 IndexedDB 读取）完成后再注入数据，避免被 init 的异步回填覆盖
  await p.waitForFunction(() => !document.documentElement.classList.contains('qz-booting'), { timeout: 30000 }).catch(() => {});
  await sleep(1800);
  await p.evaluate(SETUP);

  const st = await p.evaluate(() => {
    const root = document.getElementById('zoneStats');
    const q = s => root.querySelector(s);
    const cells = [...root.querySelectorAll('.zs-cell')];
    const svgs = [...root.querySelectorAll('svg.ui-ico')].map(s => s.getAttribute('data-ico'));
    const cs = getComputedStyle(root);
    const box = root.getBoundingClientRect();
    const tabs = document.getElementById('zoneTabs').getBoundingClientRect();
    const mods = document.getElementById('moduleBar').getBoundingClientRect();
    const ring = document.getElementById('zoneRing');
    const vals = [...root.querySelectorAll('.zs-v')].map(el => {
      const r = el.getBoundingClientRect();
      const c = el.parentElement.getBoundingClientRect();
      return { text: el.textContent.trim(), overflow: el.scrollWidth > el.clientWidth + 1, inside: r.left >= c.left - 1 && r.right <= c.right + 1 };
    });
    return {
      cells: cells.length,
      svgs,
      text: root.textContent.replace(/\s+/g, ' ').trim(),
      total: document.getElementById('zoneTotal').textContent.trim(),
      done: document.getElementById('zoneDone').textContent.trim(),
      correct: document.getElementById('zoneCorrect').textContent.trim(),
      acc: document.getElementById('zoneAccuracy').textContent.trim(),
      sub: document.getElementById('zoneAccuracySub').textContent.trim(),
      accVar: ring.style.getPropertyValue('--acc'),
      bg: cs.backgroundColor,
      bgImg: cs.backgroundImage,
      radius: cs.borderTopLeftRadius,
      w: Math.round(box.width), h: Math.round(box.height),
      tabsW: Math.round(tabs.width), modsW: Math.round(mods.width),
      overflowX: root.scrollWidth > root.clientWidth + 1,
      vals,
      ringW: Math.round(ring.getBoundingClientRect().width),
      solo: root.classList.contains('zs-solo'),
      svgInCell: cells.map(c => !!c.querySelector('svg.ui-ico'))
    };
  });

  check('A1 单卡结构：#zoneStats 内 3 个 .zs-cell + 环形区', st.cells === 3 && st.svgInCell.every(Boolean), st);
  check('A2 三个内联 SVG 图标（file-text / check-circle / target）', ['file-text', 'check-circle', 'target'].every(n => st.svgs.includes(n)), st.svgs);
  check('A3 统计区文本不再含 emoji（图标全为 SVG）', !/[\u{1F300}-\u{1FAFF}\u2705\u{1F4DD}\u{1F3AF}\u{1F4C8}]/u.test(st.text), st.text);
  check('B1 题数写纯数字：总 10 / 已做 4 / 正确 3', st.total === '10' && st.done === '4' && st.correct === '3', [st.total, st.done, st.correct]);
  check('B2 正确率 75.0% 且副标签 3/4', st.acc === '75.0%' && st.sub === '3/4', [st.acc, st.sub]);
  check('B3 环形进度变量 --acc = 75.0%', st.accVar === '75.0%', st.accVar);
  check('C1 白卡 + 14px 圆角 + 无背景图/渐变', st.bg === 'rgb(255, 255, 255)' && st.bgImg === 'none' && st.radius === '14px', [st.bg, st.bgImg, st.radius]);
  check('C2 与上方标签 / 下方模块条同宽（不越界、无横向溢出）',
    Math.abs(st.w - st.tabsW) <= 2 && Math.abs(st.w - st.modsW) <= 2 && !st.overflowX, [st.w, st.tabsW, st.modsW, st.overflowX]);
  check('C3 高度紧凑（单行卡片 ≤ 80px，旧 2×2 两行 ≥ 90px）', st.h > 50 && st.h <= 80, st.h);
  check('C4 数字完整显示（不截断、不超出格子）', st.vals.every(v => !v.overflow && v.inside), st.vals);
  check('C5 环形 48–50px（2026-12-17b 放大以容纳百分比）', st.ringW >= 48 && st.ringW <= 50, st.ringW);
  const ringFit = await p.evaluate(() => {
    const ring = document.getElementById('zoneRing');
    const acc = document.getElementById('zoneAccuracy');
    const cs = getComputedStyle(acc);
    const after = getComputedStyle(ring, '::after');
    const ringW = ring.getBoundingClientRect().width;
    const inset = parseFloat(after.top);
    const range = document.createRange();
    const rows = [];
    for (const t of ['0.0%', '59.7%', '100.0%']) {
      acc.textContent = t;
      range.selectNodeContents(acc);
      const r = range.getBoundingClientRect();
      rows.push({ t, w: +r.width.toFixed(2), hole: +(ringW - 2 * inset).toFixed(2) });
    }
    acc.textContent = '75.0%';
    return { rows, fontSize: cs.fontSize, ls: cs.letterSpacing };
  });
  check('C6 环内百分比（0.0% / 59.7% / 100.0%）完整落在白孔内、不被圆环压住', ringFit.rows.every(r => r.w <= r.hole - 4), ringFit);

  // ---------- E：面试分区只留总题数 ----------
  const ms = await p.evaluate(async () => {
    const prev = activeZone;
    activeZone = 'ms';
    try { renderZoneStats(); } catch (e) { return { err: String(e) }; }
    await new Promise(r => setTimeout(r, 60));
    const root = document.getElementById('zoneStats');
    const disp = id => getComputedStyle(document.getElementById(id)).display;
    const out = {
      solo: root.classList.contains('zs-solo'),
      done: disp('zsDoneCell'), corr: disp('zsCorrectCell'), ring: disp('zsRingWrap'),
      total: document.getElementById('zoneTotal').textContent.trim(),
      expectTotal: String(typeof countZoneQuestions === 'function' ? countZoneQuestions('ms') : '0')
    };
    activeZone = prev;
    try { renderZoneStats(); } catch (e) {}
    await new Promise(r => setTimeout(r, 60));
    return out;
  });
  check('E1 面试（ms）：zs-solo 折叠，已做/正确/环隐藏', ms.solo === true && ms.done === 'none' && ms.corr === 'none' && ms.ring === 'none', ms);
  check('E2 面试总题数仍显示（与 countZoneQuestions 同口径）', ms.total === ms.expectTotal, ms);

  // ---------- F：申论（essay-zone）折叠 ----------
  const sl = await p.evaluate(async () => {
    document.body.classList.add('essay-zone');
    await new Promise(r => setTimeout(r, 60));
    const root = document.getElementById('zoneStats');
    const disp = id => getComputedStyle(document.getElementById(id)).display;
    const cols = getComputedStyle(root.querySelector('.zs-nums')).gridTemplateColumns;
    const out = { done: disp('zsDoneCell'), corr: disp('zsCorrectCell'), ring: disp('zsRingWrap'), cols: cols.split(' ').length };
    document.body.classList.remove('essay-zone');
    return out;
  });
  check('F1 申论/综应：隐藏已做/正确/环，题数栅格收成 1 列', sl.done === 'none' && sl.corr === 'none' && sl.ring === 'none' && sl.cols === 1, sl);

  // ---------- G：皮肤（暗夜 / 护眼）对比度 ----------
  const skins = await p.evaluate(async () => {
    const out = {};
    const parse = c => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const a = m[1].split(',').map(Number); return { r: a[0], g: a[1], b: a[2] }; };
    const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
    const ratio = (a, b) => { const l1 = lum(a), l2 = lum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
    for (const sk of ['dark', 'eye']) {
      applySkin(sk);
      await new Promise(r => setTimeout(r, 900));
      const root = document.getElementById('zoneStats');
      const v = root.querySelector('.zs-v');
      const acc = document.getElementById('zoneAccuracy');
      const bg = parse(getComputedStyle(root).backgroundColor);
      const fg = parse(getComputedStyle(v).color);
      const accC = parse(getComputedStyle(acc).color);
      const ringAfter = getComputedStyle(document.getElementById('zoneRing'), '::after').backgroundColor;
      out[sk] = { bg: getComputedStyle(root).backgroundColor, ratio: +ratio(fg, bg).toFixed(2), accRatio: +ratio(accC, bg).toFixed(2), ringHole: ringAfter };
    }
    applySkin('default');
    await new Promise(r => setTimeout(r, 600));
    return out;
  });
  check('G1 暗夜：卡片底 #2d3748，数字对比度 ≥4.5，环形内孔跟随卡片底', skins.dark.bg === 'rgb(45, 55, 72)' && skins.dark.ratio >= 4.5 && skins.dark.ringHole === 'rgb(45, 55, 72)', skins.dark);
  check('G2 护眼：卡片底 #e8f5e9，数字/正确率对比度 ≥4.5，环形内孔跟随卡片底', skins.eye.bg === 'rgb(232, 245, 233)' && skins.eye.ratio >= 4.5 && skins.eye.accRatio >= 4.5 && skins.eye.ringHole === 'rgb(232, 245, 233)', skins.eye);

  // ---------- H：AI 简化解析白底 ----------
  const ai = await p.evaluate(async () => {
    const el = document.createElement('div');
    el.className = 'q-ai-result show';
    el.id = 'ai_test_style_probe';
    el.innerHTML = '<strong>AI 简化解析</strong><br>测试 <span class="q-ai-highlight">高亮</span>';
    document.body.appendChild(el);
    await new Promise(r => setTimeout(r, 50));
    const cs = getComputedStyle(el);
    const hl = getComputedStyle(el.querySelector('.q-ai-highlight'));
    const light = { bg: cs.backgroundColor, img: cs.backgroundImage, borderLeftColor: cs.borderLeftColor, borderLeftW: cs.borderLeftWidth, borderColor: cs.borderTopColor, hlBg: hl.backgroundColor, hlImg: hl.backgroundImage };
    applySkin('dark');
    await new Promise(r => setTimeout(r, 900));
    const dcs = getComputedStyle(el);
    const darkBg = dcs.backgroundColor;
    const darkBorder = dcs.borderTopColor;
    applySkin('default');
    await new Promise(r => setTimeout(r, 500));
    el.remove();
    return { light, darkBg, darkBorder };
  });
  check('H1 AI 简化解析浅色背景 = 纯白（无渐变）', ai.light.bg === 'rgb(255, 255, 255)' && ai.light.img === 'none', ai.light);
  check('H2 无紫色边框：4px 紫左边框已去掉，改为 1px 中性浅灰描边 rgb(226, 232, 240)',
    ai.light.borderLeftColor !== 'rgb(124, 58, 237)' && ai.light.borderLeftW === '1px' && ai.light.borderColor === 'rgb(226, 232, 240)', ai.light);
  check('H3 高亮强调样式未被改动（仍有高亮背景）', ai.light.hlImg !== 'none' || ai.light.hlBg !== 'rgba(0, 0, 0, 0)', ai.light);
  check('H4 暗夜皮肤仍为深底 #1e293b、边框 #334155（不被白底/浅边覆盖）', ai.darkBg === 'rgb(30, 41, 59)' && ai.darkBorder === 'rgb(51, 65, 85)', [ai.darkBg, ai.darkBorder]);

  check('Z1 全程无 JS 报错', errs.length === 0, errs.slice(0, 3));

  // 截图留档（放大数字以贴近真实形态）
  await p.evaluate(async () => {
    const set = (id, t) => { const el = document.getElementById(id); if (el) el.textContent = t; };
    set('zoneTotal', '53483'); set('zoneDone', '1508'); set('zoneCorrect', '901');
    set('zoneAccuracy', '59.7%'); set('zoneAccuracySub', '901/1508');
    const r = document.getElementById('zoneRing'); if (r) r.style.setProperty('--acc', '59.7%');
    document.querySelectorAll('#zoneTabs .zone-tab').forEach((t, i) => {
      t.classList.toggle('active', i === 0);
      t.innerHTML = (i === 0 ? '国考与省考' : '模考') + '<span class="z-count">' + (i === 0 ? '53483' : '25559') + ' 题</span>';
    });
  });
  await sleep(150);
  await p.locator('#zoneTabs').screenshot({ path: 'docs/20261217-分区统计-方案C-实显标签.png' }).catch(() => {});
  const clip = await p.evaluate(() => {
    const a = document.getElementById('zoneTabs').getBoundingClientRect();
    const b = document.getElementById('moduleBar').getBoundingClientRect();
    const pad = 10;
    return { x: 0, y: Math.max(0, a.top - pad), width: 390, height: Math.min(844, b.bottom - a.top + pad * 2) };
  });
  await p.screenshot({ path: 'docs/20261217-分区统计-方案C-实机390.png', clip });
  await ctx.close();

  // ---------- D：桌面 1280 限宽居中 ----------
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const p2 = await ctx2.newPage();
  const errs2 = [];
  p2.on('pageerror', e => errs2.push(String(e && e.message || e)));
  await p2.goto(APP, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await p2.waitForFunction(() => typeof renderZoneStats === 'function', { timeout: 60000 });
  await p2.waitForFunction(() => !document.documentElement.classList.contains('qz-booting'), { timeout: 30000 }).catch(() => {});
  await sleep(1800);
  await p2.evaluate(SETUP);
  const d = await p2.evaluate(() => {
    const r = document.getElementById('zoneStats').getBoundingClientRect();
    const c = document.querySelector('.container').getBoundingClientRect();
    const vw = window.innerWidth;
    return { w: Math.round(r.width), left: Math.round(r.left), right: Math.round(vw - r.right), cw: Math.round(c.width), cleft: Math.round(c.left), cright: Math.round(vw - c.right), h: Math.round(r.height) };
  });
  /* [UI 2026-12-17e] 用户反馈桌面「不和谐」：旧 640px 限宽孤岛已撤，改为与内容列同宽、左右边对齐 */
  check('D1 桌面宽 1280：统计卡与内容列同宽（1080）左右对齐，不再缩成 640 孤岛',
    d.w === 1080 && d.w === d.cw && Math.abs(d.left - d.cleft) <= 1 && Math.abs(d.right - d.cright) <= 1, d);
  check('D2 桌面单行高度紧凑（≤ 84px）', d.h <= 84, d);
  check('Z2 桌面无 JS 报错', errs2.length === 0, errs2.slice(0, 2));
  await ctx2.close();

  await browser.close();
  const failed = results.filter(r => !r.ok).length;
  console.log('\n' + (failed ? `FAILED ${failed}/${results.length}` : `ALL PASS  (${results.length} checks)`));
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('SCRIPT ERROR:', e); process.exit(2); });
