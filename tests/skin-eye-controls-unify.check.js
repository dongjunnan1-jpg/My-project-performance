/**
 * 回归：护眼皮肤（skin-eye）操作区配色统一 —— 2026-12-15
 * 用户反馈（截图）：护眼模式下「文件」「全部来源」两个白底控件夹在一排淡绿按钮中间很突兀，
 * 其它分区/申论/综应同样如此。
 *
 * 修复口径（淡绿底 #e8f5e9 = rgb(232,245,233) + 绿边 #a5d6a7 = rgb(165,214,167) + 深灰字 #2d3748 = rgb(45,55,72)）：
 *   ① #sourceFilter「全部来源」：原被九宫格高特异性规则（含 ID）写死白底 + #d8c3c7 边；
 *   ② #fileToggleBtn「文件」：原完全未被护眼规则覆盖（内联白底 + #ccc）；
 *   ③ 控制栏功能按钮：原绿字 + 粉棕边（.btn-outline）与同区控件不一致；
 *   ④ 未选中的分区标签 .zone-tab 原为白底；
 *   ⑤ 申论/综应筛选栏 .essay-top-filter 的 select/button 原写死白底；
 *   ⑥ 手机 mobile-mode / 电脑 pc-mode 两种前缀都要命中。
 * 同时确认：默认皮肤仍为白底、暗夜仍为深底（护眼规则不泄漏）。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/skin-eye-controls-unify.check.js
 */
const { chromium } = require('playwright');
const path = require('node:path');

const APP = 'file://' + encodeURI(path.resolve(__dirname, '..', 'index.html'));
const EYE_BG = 'rgb(232, 245, 233)';
const EYE_BD = 'rgb(165, 214, 167)';
const EYE_TX = 'rgb(45, 55, 72)';
const DARK_BG = 'rgb(45, 55, 72)';

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};

const PROBE = () => {
  const cs = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const c = getComputedStyle(el);
    return { bg: c.backgroundColor, col: c.color, bd: c.borderColor };
  };
  const ph = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    try { return getComputedStyle(el, '::placeholder').color; } catch (e) { return null; }
  };
  const btn = Array.from(document.querySelectorAll('#controls .controls-grid .btn'))
    .find(b => !b.classList.contains('is-reviewing')) || null;
  const btnCs = btn ? getComputedStyle(btn) : null;
  let zt = document.querySelector('.zone-tab:not(.active)');
  if (!zt) {
    zt = document.createElement('button');
    zt.className = 'zone-tab';
    zt.innerHTML = '测试分区<span class="z-count">0 题</span>';
    (document.getElementById('zoneTabs') || document.body).appendChild(zt);
  }
  const ztCs = getComputedStyle(zt);
  const zc = zt.querySelector('.z-count');
  const zcCs = zc ? getComputedStyle(zc) : null;
  return {
    source: cs('#filterBar #sourceFilter'),
    sourcePh: ph('#filterBar #sourceFilter'),
    fileBtn: cs('#uploadZone #fileToggleBtn'),
    uploadBtn: cs('#uploadZone #uploadButton'),
    yearSel: cs('#filterBar #yearFilter'),
    sfMulti: cs('#filterBar .sf-multi-btn'),
    clearBtn: cs('#filterBar button[onclick*="clearFilters"]'),
    ratio: cs('#filterBar .ratio-input'),
    ctrlBtn: btnCs ? { bg: btnCs.backgroundColor, col: btnCs.color, bd: btnCs.borderColor } : null,
    searchBox: cs('#controls .search-box'),
    zoneTab: { bg: ztCs.backgroundColor, col: ztCs.color },
    zoneCount: zcCs ? { col: zcCs.color } : null,
  };
};

const ESSAY_PROBE = () => {
  const out = {};
  ['#slYearFilter', '#slTopicFilter', '#slClearFilter', '#slViewToggle'].forEach((sel) => {
    const el = document.querySelector(sel);
    if (!el) { out[sel] = null; return; }
    const c = getComputedStyle(el);
    out[sel] = { bg: c.backgroundColor, col: c.color, bd: c.borderColor };
  });
  return out;
};

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1100, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('dialog', async d => { await d.dismiss(); });
  await page.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await page.waitForFunction(() => typeof applySkin === 'function' && typeof refreshFilterIcons === 'function', { timeout: 30000 });
  await page.waitForTimeout(800);
  await page.evaluate(() => {
    document.getElementById('controls').style.display = 'flex';
    document.getElementById('filterBar').style.display = 'flex';
    document.getElementById('uploadZone').style.display = 'flex';
    document.getElementById('uploadZone').classList.remove('hidden');
  });

  // ---- 护眼 · 普通分区 ----
  await page.evaluate(() => applySkin('eye'));
  await page.waitForTimeout(300);
  const eye = await page.evaluate(PROBE);
  const isEye = (o) => !!o && o.bg === EYE_BG && o.col === EYE_TX && o.bd === EYE_BD;
  check('护眼①「全部来源」#sourceFilter 淡绿底/绿边/深灰字', isEye(eye.source), JSON.stringify(eye.source));
  check('护眼①「全部来源」placeholder 深绿灰可读', eye.sourcePh === 'rgb(74, 93, 82)', eye.sourcePh);
  check('护眼②「文件」#fileToggleBtn 淡绿底/绿边/深灰字', isEye(eye.fileBtn), JSON.stringify(eye.fileBtn));
  check('护眼②「上传」#uploadButton 同款', isEye(eye.uploadBtn), JSON.stringify(eye.uploadBtn));
  check('护眼③ 同区 select 与「文件/上传」完全同色（bg/col/bd 一致）',
    eye.yearSel && eye.fileBtn && eye.yearSel.bg === eye.fileBtn.bg && eye.yearSel.col === eye.fileBtn.col && eye.yearSel.bd === eye.fileBtn.bd,
    JSON.stringify({ sel: eye.yearSel, file: eye.fileBtn }));
  check('护眼③ 九宫格其它控件（排序/清除/正确率）同款',
    isEye(eye.sfMulti) && isEye(eye.clearBtn) && isEye(eye.ratio),
    JSON.stringify({ sf: eye.sfMulti, clr: eye.clearBtn, ratio: eye.ratio }));
  check('护眼④ 控制栏功能按钮淡绿底/绿边/深灰字（不再是绿字+粉棕边）', isEye(eye.ctrlBtn), JSON.stringify(eye.ctrlBtn));
  check('护眼④ 控制栏搜索框同款', isEye(eye.searchBox), JSON.stringify(eye.searchBox));
  check('护眼⑤ 未选中的分区标签不再白底（淡绿底/深灰字）',
    eye.zoneTab && eye.zoneTab.bg === EYE_BG && eye.zoneTab.col === EYE_TX, JSON.stringify(eye.zoneTab));
  check('护眼⑤ 分区标签题数可读深绿灰', eye.zoneCount && eye.zoneCount.col === 'rgb(74, 93, 82)', JSON.stringify(eye.zoneCount));

  // ---- 护眼 · 手机 mobile-mode 前缀（含 ID 高特异性的 #sourceFilter 也要命中） ----
  await page.evaluate(() => {
    document.body.classList.remove('pc-mode');
    document.body.classList.add('mobile-mode');
    document.getElementById('filterBar').style.display = 'flex';
  });
  await page.waitForTimeout(250);
  const mob = await page.evaluate(PROBE);
  check('护眼·mobile-mode：「全部来源」仍淡绿（不被白底规则反超）', isEye(mob.source), JSON.stringify(mob.source));
  check('护眼·mobile-mode：「文件」仍淡绿', isEye(mob.fileBtn), JSON.stringify(mob.fileBtn));
  check('护眼·mobile-mode：控制栏按钮仍淡绿', isEye(mob.ctrlBtn), JSON.stringify(mob.ctrlBtn));

  // ---- 护眼 · 申论/综应筛选栏（真实中心里的动态控件：临时挂同结构 DOM 校验 CSS 规则） ----
  await page.evaluate(() => {
    document.body.classList.add('essay-zone');
    const bar = document.createElement('div');
    bar.className = 'filter-bar essay-top-filter';
    bar.id = 'eyeTestEssayBar';
    bar.innerHTML = '<select id="slYearFilter" class="essay-dynamic"><option>全部年份</option></select>'
      + '<select id="slTopicFilter" class="essay-dynamic"><option>全部话题</option></select>'
      + '<button id="slViewToggle" class="essay-dynamic" type="button">题型视图</button>'
      + '<button id="slClearFilter" class="essay-dynamic" type="button">清除筛选</button>';
    document.body.appendChild(bar);
  });
  await page.waitForTimeout(250);
  let essay = await page.evaluate(ESSAY_PROBE);
  const allEye = Object.values(essay).every(isEye);
  check('护眼⑥ 申论/综应筛选栏（mobile-mode）select/button 淡绿底/绿边/深灰字', allEye, JSON.stringify(essay));
  await page.evaluate(() => {
    document.body.classList.remove('mobile-mode');
    document.body.classList.add('pc-mode');
  });
  await page.waitForTimeout(250);
  essay = await page.evaluate(ESSAY_PROBE);
  check('护眼⑥ 申论/综应筛选栏（pc-mode）select/button 同款', Object.values(essay).every(isEye), JSON.stringify(essay));
  await page.evaluate(() => {
    document.body.classList.remove('essay-zone');
    document.body.classList.add('pc-mode');
    const b = document.getElementById('eyeTestEssayBar');
    if (b) b.remove();
  });

  // ---- 默认 / 暗夜 不回归 ----
  await page.evaluate(() => applySkin('default'));
  await page.waitForTimeout(300);
  const dflt = await page.evaluate(PROBE);
  check('默认皮肤：「全部来源」「文件」仍白底（护眼规则未泄漏）',
    dflt.source && dflt.source.bg === 'rgb(255, 255, 255)' && dflt.fileBtn && dflt.fileBtn.bg === 'rgb(255, 255, 255)',
    JSON.stringify({ src: dflt.source, file: dflt.fileBtn }));

  await page.evaluate(() => applySkin('dark'));
  await page.waitForTimeout(300);
  const dark = await page.evaluate(PROBE);
  check('暗夜皮肤：「全部来源」「文件」深底浅字保持',
    dark.source && dark.source.bg === DARK_BG && dark.fileBtn && dark.fileBtn.bg === DARK_BG
      && dark.source.col === 'rgb(226, 232, 240)' && dark.fileBtn.col === 'rgb(226, 232, 240)',
    JSON.stringify({ src: dark.source, file: dark.fileBtn }));

  const jsErrs = errors.filter(e => !/ResizeObserver/.test(e));
  check('无 JS 报错', jsErrs.length === 0, jsErrs.slice(0, 2).join('; '));
  await browser.close();
  console.log(fails === 0 ? '\n全部通过' : '\n失败 ' + fails + ' 项');
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('FAIL:', e.stack || e.message); process.exit(1); });
