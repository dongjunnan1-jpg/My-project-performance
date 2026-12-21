/* 2026-12-21 申论/综应「题型视图」卡片按钮跟随主题色 回归测试
 * 覆盖：A 申论默认主题（紫）细分题型/综合练习/叶子按钮 = --deep，叶子底 = --light；
 *       B 综应默认主题（青）同款；C 多套皮肤（eye/klein/burgundy/shenburen）跟随 --deep/--light；
 *       D 暗夜皮肤下按钮和卡片文字对比度达标且不再是旧写死的蓝/红；E 全程无 JS 报错。
 * 运行：NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/essay-cards-theme-color-20261221.check.js
 */
const { chromium } = require('playwright');
const path = require('node:path');
const APP = 'file://' + encodeURI('/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/我的程序/My project-performance/index.html');
const KU = '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/总库';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, info) { if (cond) { pass++; console.log('✅ ' + name); } else { fail++; console.log('❌ ' + name + (info ? ' :: ' + info : '')); } }
(async () => {
  const b = await chromium.launch({ channel: 'chrome' });
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(APP, { waitUntil: 'load', timeout: 120000 }); await sleep(1000);
  const load = async (file, zone) => {
    await p.setInputFiles('#fileInput', [file]);
    for (let i = 0; i < 120; i++) { await sleep(350); if (await p.evaluate((z) => typeof getZoneQuestions === 'function' && getZoneQuestions(z, '__all__').length > 0, zone)) break; }
    await p.evaluate((z) => switchZone(z), zone); await sleep(1100);
    await p.evaluate(() => essaySetView('cards')); await sleep(1400);
  };
  const read = () => p.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    const q = s => { const e = document.querySelector(s); if (!e) return null; const c = getComputedStyle(e); return { color: c.color, bg: c.backgroundColor }; };
    const hex = h => { h = h.trim().replace('#', ''); return [0, 2, 4].map(i => parseInt(h.substr(i, 2), 16)); };
    const toRgb = s => { const m = s.match(/\d+/g); return m ? m.slice(0, 3).map(Number) : null; };
    const lum = rgb => { const a = rgb.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2]; };
    const contrast = (a, b) => { const la = lum(toRgb(a)), lb = lum(toRgb(b)); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };
    return { deep: cs.getPropertyValue('--deep').trim(), light: cs.getPropertyValue('--light').trim(), deepRgb: 'rgb(' + hex(cs.getPropertyValue('--deep')).join(', ') + ')', lightRgb: 'rgb(' + hex(cs.getPropertyValue('--light')).join(', ') + ')',
      cards: document.querySelectorAll('.etype-card').length, detail: q('.etype-detail'), go: q('.etype-go'), leaf: q('.etype-leaf-btn'), name: q('.etype-name'), card: q('.etype-card') };
  });

  // A 申论默认
  await load(path.join(KU, '申论总库', '申论_2025_64卷.json'), 'sl');
  const A = await read();
  check('A1 申论题型视图有卡片，细分题型/综合练习颜色 = 主题 --deep（紫 #6d28d9）',
    A.cards > 0 && A.detail && A.go && A.detail.color === A.deepRgb && A.go.color === A.deepRgb && A.deepRgb === 'rgb(109, 40, 217)', JSON.stringify(A).slice(0, 300));
  check('A2 叶子按钮文字 = --deep、底色 = --light（无多叶子按钮的题型不适用）',
    !A.leaf || (A.leaf.color === A.deepRgb && A.leaf.bg === A.lightRgb), JSON.stringify(A.leaf));
  // C 皮肤
  for (const skin of ['eye', 'klein', 'burgundy', 'shenburen']) {
    await p.evaluate((s) => { currentSkin = s; applySkin(s); }, skin); await sleep(600);
    await p.evaluate(() => essaySetView('cards')); await sleep(1100);
    const r = await read();
    check('C ' + skin + '：细分题型/综合练习 = --deep，叶子底 = --light',
      r.cards > 0 && r.detail.color === r.deepRgb && r.go.color === r.deepRgb && (!r.leaf || r.leaf.color === r.deepRgb) && (!r.leaf || r.leaf.bg === r.lightRgb),
      JSON.stringify({ deep: r.deep, detail: r.detail, go: r.go, leaf: r.leaf }).slice(0, 260));
  }
  await p.evaluate(() => { currentSkin = 'dark'; applySkin('dark'); }); await sleep(600);
  await p.evaluate(() => essaySetView('cards')); await sleep(1100);
  const D = await p.evaluate(() => {
    const q = s => { const e = document.querySelector(s); return e ? getComputedStyle(e) : null; };
    const toRgb = s => s.match(/\d+/g).slice(0, 3).map(Number);
    const lum = rgb => { const a = rgb.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2]; };
    const cr = (a, b) => { const la = lum(toRgb(a)), lb = lum(toRgb(b)); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };
    const det = q('.etype-detail'), go = q('.etype-go'), leaf = q('.etype-leaf-btn'), nm = q('.etype-name'), card = q('.etype-card');
    return { cards: document.querySelectorAll('.etype-card').length, det: det && det.color, go: go && go.color, leaf: leaf && leaf.color, name: nm && nm.color, cardBg: card && card.backgroundColor,
      crDet: det && +cr(det.color, card.backgroundColor).toFixed(2), crGo: go && +cr(go.color, card.backgroundColor).toFixed(2), crName: nm && +cr(nm.color, card.backgroundColor).toFixed(2) };
  });
  check('D 暗夜皮肤：卡片/按钮颜色不再是旧写死 #3b82f6/#e0455a，对比度 ≥3.0', D.cards > 0 && D.det !== 'rgb(59, 130, 246)' && D.go !== 'rgb(224, 69, 90)' && D.crDet >= 3 && D.crGo >= 3 && D.crName >= 4.5, JSON.stringify(D));
  await p.evaluate(() => { currentSkin = 'default'; applySkin('default'); }); await sleep(500);

  // B 综应默认
  await load(path.join(KU, '综应题目', '综应_A_带材料_854题.json'), 'zy');
  const B = await read();
  check('B1 综应题型视图细分题型/综合练习 = 主题 --deep（青 #0e7490）',
    B.cards > 0 && B.detail.color === B.deepRgb && B.go.color === B.deepRgb && B.deepRgb === 'rgb(14, 116, 144)', JSON.stringify({ deep: B.deep, detail: B.detail, go: B.go }));
  check('B2 综应叶子按钮（如有）= --deep / --light', !B.leaf || (B.leaf.color === B.deepRgb && B.leaf.bg === B.lightRgb), JSON.stringify(B.leaf));
  check('E 全程无 JS 报错', errs.length === 0, errs.slice(0, 2).join(' | '));
  console.log(`\n共 ${pass + fail} 项：通过 ${pass}，失败 ${fail}`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
