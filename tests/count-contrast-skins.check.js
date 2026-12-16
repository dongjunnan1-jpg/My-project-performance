// 题数文字在 13 套皮肤下的可读性回归（2026-12-12）
// 线上现象（用户截图）：马尔斯绿皮肤下，「模块」胶囊选中时（如「政治理论」）下面那行题数几乎看不见。
// 根因：`.module-btn .count` 写死 `color: var(--text-muted); opacity: .8`，而选中项底色是主题深色渐变
//   ⇒ 深灰字压在深色底上；未选中项在浅底上又被 .8 的不透明度二次混色，小字号最先糊掉。
// 同类写法还出现在 `.zone-tab .z-count`、`.file-tab .ft-count`，以及申步伦黄的统计胶囊（--deep 白底 4.05）。
//
// 本测试对每套皮肤逐一量：文字色（含 opacity 混色）与「实际底色」的 WCAG 对比度。
// 判定口径：
//   · 小字号（11–13.5px）题数 = 普通文本，门槛 4.5:1；
//   · 渐变底取所有色标的平均值（≈ 卡片中段，也是文字实际压着的那一片），只取首色会低估；
//   · `.zone-tab`/`.module-btn` 有 .2s 背景过渡，切皮肤后必须等过渡结束再量，否则量到中间色误判。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const APP = 'file://' + encodeURI(path.join(process.cwd(), 'index.html'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('✓ ' + name); }
  else { fail++; console.log('✗ ' + name + ' — ' + (detail || '')); }
}

const HELPERS = `window.__ck = (function(){
  function parseColor(str){
    if (!str) return null;
    const m = String(str).match(/rgba?\\(([^)]+)\\)/);
    if (!m) return null;
    const p = m[1].split(',').map(v => parseFloat(v));
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  }
  function gradientColor(bgImage){
    if (!bgImage || bgImage === 'none' || bgImage.indexOf('gradient') === -1) return null;
    const all = bgImage.match(/rgba?\\([^)]+\\)/g) || [];
    const cs = all.map(parseColor).filter(Boolean);
    if (!cs.length) return null;
    const n = cs.length;
    return { r: cs.reduce((a,c) => a + c.r, 0)/n, g: cs.reduce((a,c) => a + c.g, 0)/n,
             b: cs.reduce((a,c) => a + c.b, 0)/n, a: 1 };
  }
  function effBg(el){
    let node = el;
    while (node && node.nodeType === 1) {
      const cs = getComputedStyle(node);
      const g = gradientColor(cs.backgroundImage);
      if (g && g.a > 0) return g;
      const c = parseColor(cs.backgroundColor);
      if (c && c.a >= 0.999) return c;
      node = node.parentElement;
    }
    return { r: 255, g: 255, b: 255, a: 1 };
  }
  function lum(c){
    const f = [c.r, c.g, c.b].map(v => { v = v / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055)/1.055, 2.4); });
    return 0.2126*f[0] + 0.7152*f[1] + 0.0722*f[2];
  }
  function ratio(a, b){
    const la = lum(a), lb = lum(b);
    return +(((Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05))).toFixed(2);
  }
  function measure(sel){
    const el = document.querySelector(sel);
    if (!el) return null;
    const cs = getComputedStyle(el);
    const fg = parseColor(cs.color);
    if (!fg) return null;
    const bg = effBg(el);
    const alpha = parseFloat(cs.opacity) * (fg.a || 1);
    const eff = { r: fg.r*alpha + bg.r*(1-alpha), g: fg.g*alpha + bg.g*(1-alpha), b: fg.b*alpha + bg.b*(1-alpha) };
    return { ratio: ratio(eff, bg), color: cs.color, opacity: cs.opacity, fontSize: cs.fontSize,
             bg: 'rgb(' + Math.round(bg.r) + ',' + Math.round(bg.g) + ',' + Math.round(bg.b) + ')',
             text: (el.textContent || '').trim().slice(0, 10) };
  }
  return { measure: measure, ratio: ratio };
})();`;

const TARGETS = [
  ['.zone-tab.active .z-count', '分区·选中题数'],
  ['.zone-tab:not(.active) .z-count', '分区·未选题数'],
  ['.module-btn.active .count', '模块·选中题数'],
  ['.module-btn:not(.active) .count', '模块·未选题数'],
  ['.zone-stats .zs-v', '统计数字']
];

(async () => {
  const src = fs.readFileSync('index.html', 'utf8');
  // ---------- A. 源码级：不许再出现「写死 muted + 压不透明度」的题数样式 ----------
  check('A1 模块题数不再写死 --text-muted + opacity',
    !/\.module-btn \.count \{[^}]*color:\s*var\(--text-muted\)[^}]*opacity:\s*\.8/.test(src),
    '仍存在 color:var(--text-muted); opacity:.8');
  check('A2 模块选中态有显式颜色（--on-main）',
    /\.module-btn\.active \.count \{[^}]*color:\s*var\(--on-main\)/.test(src));
  check('A3 文件页签计数不再叠加 .85 不透明度',
    !/\.file-tab \.ft-count \{[^}]*opacity:\s*\.85/.test(src));
  check('A4 统计数字用 --accent-text（申步伦黄 --deep 仅 4.05:1；2026-12-17 方案 C 单卡）',
    /\.zone-stats \.zs-v \{[^}]*color:\s*var\(--accent-text\)/.test(src));

  const b = await chromium.launch({ channel: 'chrome' });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.goto(APP, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await p.waitForFunction(() => typeof window.applySkin === 'function' && typeof SKIN_THEMES === 'object');
  await sleep(1200);
  await p.evaluate(HELPERS);
  const skins = await p.evaluate(() => Object.keys(SKIN_THEMES));
  check('B0 皮肤清单可读（≥13 套）', skins.length >= 13, String(skins.length));

  const rows = [];
  for (const sk of skins) {
    await p.evaluate(s => applySkin(s), sk);
    await sleep(900);            // 等 .2s 背景过渡结束
    const items = {};
    for (const [sel, label] of TARGETS) {
      const m = await p.evaluate(s => window.__ck.measure(s), sel);
      if (m) items[label] = m;
    }
    // 首页没有题库时模块条只有「全部」一个胶囊（必然是选中态）⇒ 临时摘掉 active 类，
    //   在同一个元素上量「未选中」分支（只动 class，不动 DOM 结构与数据）。
    const mod = await p.evaluate(() => {
      const btn = document.querySelector('.module-btn');
      if (!btn || !window.__ck) return null;
      const had = btn.classList.contains('active');
      btn.classList.add('active');
      const act = window.__ck.measure('.module-btn.active .count');
      btn.classList.remove('active');
      const ina = window.__ck.measure('.module-btn:not(.active) .count');
      if (had) btn.classList.add('active');
      return { act: act, ina: ina };
    });
    if (mod && mod.act) items['模块·选中题数'] = mod.act;
    if (mod && mod.ina) items['模块·未选题数'] = mod.ina;
    rows.push({ skin: sk, items: items });
    const brief = Object.entries(items).map(([k, v]) => k + '=' + v.ratio).join('  ');
    console.log('   ' + sk.padEnd(10) + brief);
  }

  check('B1 每套皮肤都量到了分区与模块题数',
    rows.every(r => r.items['分区·选中题数'] && r.items['模块·选中题数'] && r.items['模块·未选题数']),
    JSON.stringify(rows.map(r => r.skin + ':' + Object.keys(r.items).length)));

  const low = [];
  rows.forEach(r => Object.entries(r.items).forEach(([label, m]) => {
    if (m.ratio < 4.5) low.push({ skin: r.skin, label: label, ratio: m.ratio, color: m.color, bg: m.bg });
  }));
  check('B2 全部皮肤 × 全部题数节点 对比度 ≥4.5', low.length === 0, JSON.stringify(low.slice(0, 4)));

  const opaque = [];
  rows.forEach(r => Object.entries(r.items).forEach(([label, m]) => {
    if (Number(m.opacity) < 1) opaque.push({ skin: r.skin, label: label, opacity: m.opacity });
  }));
  check('B3 题数文字不再压不透明度（避免二次混色）', opaque.length === 0, JSON.stringify(opaque.slice(0, 4)));

  // 选中态必须随皮肤换色：不能出现「深底 + 深字」的同色系组合
  const same = [];
  rows.forEach(r => ['分区·选中题数', '模块·选中题数'].forEach(label => {
    const m = r.items[label];
    if (!m) return;
    const a = (m.color.match(/\d+/g) || []).map(Number);
    const c = (m.bg.match(/\d+/g) || []).map(Number);
    const dist = Math.abs(a[0] - c[0]) + Math.abs(a[1] - c[1]) + Math.abs(a[2] - c[2]);
    if (dist < 120) same.push({ skin: r.skin, label: label, color: m.color, bg: m.bg, dist: dist });
  }));
  check('B4 选中态文字与底色不是近色（色差 ≥120）', same.length === 0, JSON.stringify(same.slice(0, 3)));

  check('B5 无页面错误', errs.length === 0, JSON.stringify(errs.slice(0, 2)));

  await b.close();
  console.log(`\n${pass} 通过 / ${fail} 失败`);
  process.exit(fail ? 1 : 0);
})();
