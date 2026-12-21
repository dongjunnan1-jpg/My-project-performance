/**
 * 回归：综应分区与申论口径一致 —— 护眼配色统一 + 导出 PDF 左材料 / 右题干+参考答案+解析（2026-12-15）
 *
 * 背景：用户确认申论已修复后追问「综应的分区是不是也像申论当前这样呢？」
 * 核查结论：代码层面 sl/zy 共用同一套分支（body class essay-zone/zy-zone、
 *   pdfEssayQuestionHtml + getZyQuestionMaterialIndices、护眼规则含 [id^="zy"]），
 *   但此前没有任何针对 zy 的回归测试，本文件把这两条口径钉住：
 *
 *   A. 综应导入后属于 zy 分区，body 带 essay-zone + zy-zone；
 *   B. 护眼模式下综应筛选栏（#zyYearFilter/#zyProvinceFilter/#zyTopicFilter/
 *      #zyViewToggle/#zyClearFilter）、上传区按钮、控制栏全部按钮、未选中分区标签
 *      统一为淡绿底 #e8f5e9 + 绿边 #a5d6a7 + 深灰字 #2d3748（桌面 + 390px 手机）；
 *   C. 导出 PDF：每题一块 .eq + .eq-grid 两栏；左栏只放本题引用材料
 *      （逐题与做题界面 .essay-split 的「材料N」标签完全一致，不是整卷全部材料）；
 *      右栏 = 题干 + 参考答案 + 解析；题头含真实题号/分值/试卷名/根据材料N；
 *   D. 1400px 左右同排等宽不溢出、390px 退回上下堆叠；A4 PDF 多页且全文含
 *      材料 / 题干 / 参考答案 / 解析原文，第 1 页即左右两栏；
 *   E. 取消「附带答案 / 附带解析」：复用同一窗口，只剩材料 + 题干；
 *   F. 全程无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/zy-essay-pdf-split-eye.check.js
 */
const { chromium } = require('playwright');
const { execSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const ZY_SRC = '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/总库/综应题目/综应_全地区_带材料_合并_1375题.json';
const TMP = path.join(os.tmpdir(), 'zy-essay-pdf-split-eye');
const sleep = ms => new Promise(r => setTimeout(r, ms));

const EYE_BG = 'rgb(232, 245, 233)';
const EYE_BD = 'rgb(165, 214, 167)';
const EYE_TX = 'rgb(45, 55, 72)';

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};

const stripHtml = s => String(s || '').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, '');

function buildFixture() {
  if (!fs.existsSync(ZY_SRC)) return null;
  const data = JSON.parse(fs.readFileSync(ZY_SRC, 'utf8'));
  const by = {};
  (data.questions || []).forEach(q => {
    if (!q || !q._paperName || !Array.isArray(q._materials) || !q._materials.length) return;
    (by[q._paperName] = by[q._paperName] || []).push(q);
  });
  for (const name of Object.keys(by)) {
    const qs = by[name];
    if (qs.length !== 4) continue;
    const mats = qs[0]._materials || [];
    if (mats.length < 2) continue; // 至少 2 段材料，才能验证「只取本题引用」而不是全放
    const okAll = qs.every(q =>
      (q.solutionAccessories || []).some(s => s.label === 'reference' && s.content) &&
      (q.solutionAccessories || []).some(s => s.label === 'demonstrate' && s.content) &&
      (q.accessories || []).some(a => (a.materialIndexes || []).length));
    if (!okAll) continue;
    const refCounts = qs.map(q => {
      const set = new Set();
      (q.accessories || []).forEach(a => (a.materialIndexes || []).forEach(id => set.add(id)));
      return set.size;
    });
    if (!refCounts.some(c => c < mats.length)) continue; // 需要至少一题只引用部分材料
    fs.mkdirSync(TMP, { recursive: true });
    const out = path.join(TMP, '综应_测试卷.json');
    fs.writeFileSync(out, JSON.stringify({ part: 'zy', questions: qs, materialsByPaper: {} }));
    return { file: out, qs, mats, paperName: name };
  }
  return null;
}

(async () => {
  const fx = buildFixture();
  if (!fx) { console.error('综应题库里没找到可用的 4 题带材料试卷'); process.exit(2); }
  console.log('测试用卷：' + fx.paperName + '（' + fx.qs.length + '题 / ' + fx.mats.length + '材料）');

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 1400, height: 950 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { try { await d.dismiss(); } catch (e) {} });

  await p.goto(APP, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await sleep(1500);
  await p.setInputFiles('#fileInput', [fx.file]);
  for (let i = 0; i < 120; i++) { await sleep(300); if (await p.evaluate(() => getZoneQuestions('zy', '__all__').length) > 0) break; }
  await p.evaluate(() => switchZone('zy'));
  await sleep(1600);
  await p.evaluate(() => essaySetView('list'));
  await sleep(1100);
  /* [UI 2026-12-21] 列表视图改为「试卷卡 + 紧凑题目行」，展开第一道题的 .essay-row 才能看到完整分栏题卡 */
  await p.evaluate(() => { const d = document.querySelector('.essay-paper-group'); if (d) d.open = true; const r = document.querySelector('.essay-row'); if (r) r.open = true; });
  await sleep(600);

  // ---- A 综应分区与做题界面分栏 ----
  const zone = await p.evaluate(() => {
    const sps = Array.from(document.querySelectorAll('.essay-split'));
    return {
      n: getZoneQuestions('zy', '__all__').length,
      cls: document.body.className,
      splits: sps.length,
      labels: sps.map(sp => Array.from(sp.querySelectorAll('.essay-split-left .q-material strong')).map(e => e.textContent.replace(/\s+/g, ''))),
      mats: document.querySelectorAll('.essay-split .q-material').length,
    };
  });
  check('A1 综应题导入 zy 分区共 4 题，body 带 essay-zone + zy-zone',
    zone.n === 4 && /essay-zone/.test(zone.cls) && /zy-zone/.test(zone.cls), zone.cls);
  check('A2 做题界面每题都是左右分栏（4 个 .essay-split），左栏按本题引用材料逐题不同',
    zone.splits === 4 && zone.mats === 5 && zone.labels.some(l => l.length === 2) && zone.labels.some(l => l.length === 1),
    JSON.stringify(zone.labels));

  // ---- B 护眼模式配色（桌面 + 手机）----
  const PROBE_EYE = () => {
    const BG = 'rgb(232, 245, 233)', BD = 'rgb(165, 214, 167)', TX = 'rgb(45, 55, 72)';
    const cs = el => { const c = getComputedStyle(el); return { bg: c.backgroundColor, bd: c.borderColor, col: c.color }; };
    const isEye = o => o && o.bg === BG && o.bd === BD && o.col === TX;
    const filterEls = Array.from(document.querySelectorAll('.essay-top-filter select[id^="zy"], .essay-top-filter button[id^="zy"]')).filter(e => e.offsetParent);
    const filter = filterEls.map(e => ({ id: e.id, ...cs(e) }));
    const ctrl = Array.from(document.querySelectorAll('#controls button')).filter(e => e.offsetParent && !e.classList.contains('is-reviewing')).map(e => ({ txt: (e.textContent || '').trim().slice(0, 8), ...cs(e) }));
    const zt = document.querySelector('.zone-tab:not(.active)');
    return {
      filterCount: filter.length,
      filterAllEye: filter.length >= 5 && filter.every(isEye),
      filterBad: filter.filter(o => !isEye(o)),
      upload: { file: cs(document.querySelector('#uploadZone #fileToggleBtn')), btn: cs(document.querySelector('#uploadZone #uploadButton')) },
      ctrlCount: ctrl.length,
      ctrlAllEye: ctrl.length >= 5 && ctrl.every(isEye),
      ctrlBad: ctrl.filter(o => !isEye(o)),
      zoneTab: zt ? cs(zt) : null,
    };
  };

  await p.evaluate(() => applySkin('eye'));
  await sleep(500);
  const eyeD = await p.evaluate(PROBE_EYE);
  check('B1 桌面护眼：综应筛选栏控件（年份/省份/类别/视图/清除等）统一淡绿底+绿边+深灰字',
    eyeD.filterCount >= 5 && eyeD.filterAllEye, JSON.stringify(eyeD.filterBad) + ' count=' + eyeD.filterCount);
  check('B2 桌面护眼：「文件」「上传」按钮同款淡绿，不再白底/粉棕边',
    eyeD.upload.file.bg === EYE_BG && eyeD.upload.file.bd === EYE_BD && eyeD.upload.btn.bg === EYE_BG && eyeD.upload.btn.bd === EYE_BD,
    JSON.stringify(eyeD.upload));
  check('B3 桌面护眼：控制栏全部可见按钮（导出/备份/PDF/重置/笔记/收藏）同款淡绿',
    eyeD.ctrlAllEye, JSON.stringify(eyeD.ctrlBad).slice(0, 200) + ' n=' + eyeD.ctrlCount);
  check('B4 桌面护眼：未选中分区标签淡绿底', eyeD.zoneTab && eyeD.zoneTab.bg === EYE_BG && eyeD.zoneTab.col === EYE_TX, JSON.stringify(eyeD.zoneTab));

  await p.setViewportSize({ width: 390, height: 844 });
  await sleep(800);
  await p.evaluate(() => applySkin('eye'));
  await sleep(400);
  const eyeM = await p.evaluate(PROBE_EYE);
  check('B5 手机 390px 护眼：筛选栏 + 文件/上传按钮仍为同款淡绿（无白底残留）',
    eyeM.filterAllEye && eyeM.upload.file.bg === EYE_BG && eyeM.upload.btn.bg === EYE_BG,
    JSON.stringify(eyeM.filterBad) + ' / ' + JSON.stringify(eyeM.upload));
  await p.setViewportSize({ width: 1400, height: 950 });
  await sleep(700);
  await p.evaluate(() => applySkin('default'));
  await sleep(300);

  // ---- C 导出 PDF（默认附带参考答案 + 解析）----
  await p.locator('#controls button', { hasText: '导出 PDF' }).first().click();
  await p.waitForSelector('#pdfOptGo', { timeout: 8000 });
  const [popup] = await Promise.all([
    p.waitForEvent('popup', { timeout: 25000 }),
    p.click('#pdfOptGo')
  ]);
  await popup.waitForSelector('.doc .eq', { timeout: 20000 });
  await sleep(500);

  const info = await popup.evaluate(() => {
    const doc = document.querySelector('.doc');
    const eqs = Array.from(doc.querySelectorAll('.eq'));
    const first = eqs[0];
    const fl = first.querySelector('.eq-left'), fr = first.querySelector('.eq-right');
    return {
      eqs: eqs.length,
      grids: doc.querySelectorAll('.eq-grid').length,
      ans: doc.querySelectorAll('.eq-ans').length,
      sol: eqs.filter(eq => Array.from(eq.querySelectorAll('.eq-sol')).some(s => (s.querySelector('.eq-sol-body') || s).innerText.trim().length > 0)).length,
      labels: eqs.map(eq => Array.from(eq.querySelectorAll('.eq-left .eq-mat strong')).map(e => e.textContent.replace(/\s+/g, ''))),
      firstHead: first.querySelector('.eq-head') ? first.querySelector('.eq-head').innerText.replace(/\n+/g, ' | ') : '',
      firstLeft: fl ? fl.innerText : '',
      firstRight: fr ? fr.innerText : '',
      leftHasQ: !!(fl && fl.querySelector('.eq-q')),
      rightHasMat: !!(fr && fr.querySelector('.eq-mat')),
      rawMarker: /\[materialid\]/.test(doc.innerHTML),
    };
  });
  const labelsSame = JSON.stringify(info.labels) === JSON.stringify(zone.labels);
  check('C1 4 题各一块 .eq 且都套左右两栏 table（.eq-grid），答案/解析每题目录齐全',
    info.eqs === 4 && info.grids === 4 && info.ans === 4 && info.sol === 4,
    `eq=${info.eqs} grid=${info.grids} ans=${info.ans} sol=${info.sol}`);
  check('C2 逐题左栏材料标签与做题界面完全一致（只放本题引用材料，含仅 1 段材料的题）',
    labelsSame && info.labels.filter(l => l.length === 1).length >= 2, JSON.stringify(info.labels));
  check('C3 左栏仅材料、右栏仅题干+答案+解析；无 [materialid] 残留',
    !info.leftHasQ && !info.rightHasMat && !info.rawMarker, JSON.stringify({ leftHasQ: info.leftHasQ, rightHasMat: info.rightHasMat, rawMarker: info.rawMarker }));

  const mat0 = stripHtml(fx.mats[0].content).slice(8, 28);
  const q0 = stripHtml(fx.qs[0].content).slice(0, 16);
  check('C4 首题左栏含材料正文原文，不含题干',
    info.firstLeft.replace(/\s+/g, '').includes(mat0) && !info.firstLeft.includes(q0),
    'matChunk=' + mat0);
  check('C5 首题右栏含题干、参考答案与解析原文',
    info.firstRight.replace(/\s+/g, '').includes(q0) && /参考答案/.test(info.firstRight) && /解析/.test(info.firstRight) && /审题/.test(info.firstRight),
    info.firstRight.replace(/\n/g, ' ').slice(0, 140));
  check('C6 题头含真实题号/分值/试卷名/根据材料N',
    /第\s*1\s*题/.test(info.firstHead) && /\d+\s*分/.test(info.firstHead) && info.firstHead.includes(fx.paperName.slice(0, 12)) && /根据材料/.test(info.firstHead),
    info.firstHead);

  // ---- D1/D2 视口几何：1400 并排，390 堆叠 ----
  await popup.setViewportSize({ width: 1400, height: 900 });
  await sleep(350);
  const geo = await popup.evaluate(() => {
    const g = document.querySelector('.eq-grid');
    const l = g.querySelector('.eq-left').getBoundingClientRect();
    const r = g.querySelector('.eq-right').getBoundingClientRect();
    const doc = document.querySelector('.doc').getBoundingClientRect();
    return {
      sameRow: Math.abs(l.top - r.top) <= 2,
      lw: Math.round(l.width), rw: Math.round(r.width),
      adjacent: Math.abs(r.left - l.right) <= 2,
      inside: l.left >= doc.left - 1 && r.right <= doc.right + 1,
      sw: document.documentElement.scrollWidth, vw: innerWidth,
    };
  });
  check('D1 1400px：左右同排、等宽（差 ≤6px）、相邻且在版心内、无横向溢出',
    geo.sameRow && Math.abs(geo.lw - geo.rw) <= 6 && geo.adjacent && geo.inside && geo.sw <= geo.vw, JSON.stringify(geo));

  await popup.setViewportSize({ width: 390, height: 844 });
  await sleep(350);
  const narrow = await popup.evaluate(() => {
    const g = document.querySelector('.eq-grid');
    const l = g.querySelector('.eq-left'), r = g.querySelector('.eq-right');
    const lr = l.getBoundingClientRect(), rr = r.getBoundingClientRect();
    return { disp: getComputedStyle(l).display, stacked: rr.top >= lr.bottom - 1, sw: document.documentElement.scrollWidth, vw: innerWidth };
  });
  check('D2 390px：两栏退回上下堆叠（材料在上、题目在下）且不横向溢出',
    narrow.disp === 'block' && narrow.stacked && narrow.sw <= narrow.vw, JSON.stringify(narrow));
  await popup.setViewportSize({ width: 1400, height: 900 });
  await sleep(300);

  // ---- D3/D4 A4 PDF ----
  const html = await popup.content();
  const neutral = html.replace(/window\.print\(\)/g, 'void 0');
  const p2 = await b.newPage();
  await p2.setContent(neutral, { waitUntil: 'load' });
  await sleep(600);
  const pdfPath = path.join(TMP, '综应-左材料右题答析.pdf');
  await p2.pdf({ path: pdfPath, format: 'A4', printBackground: true });
  await p2.close();
  let pages = -1, txt = '', txtP1 = '';
  try {
    const meta = execSync('pdfinfo "' + pdfPath + '"', { encoding: 'utf8' });
    const m = meta.match(/Pages:\s+(\d+)/);
    if (m) pages = +m[1];
    txt = execSync('pdftotext -layout "' + pdfPath + '" -', { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    txtP1 = execSync('pdftotext -f 1 -l 1 -layout "' + pdfPath + '" -', { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  } catch (e) {}
  check('D3 A4 打印成 PDF 成功且多页（4 题含材料/参考答案/长解析）', pages >= 2, 'pages=' + pages);
  check('D4 PDF 全文含材料正文 / 题干 / 参考答案 / 解析原文，且第 1 页即左右并排',
    txt.includes('参考答案') && txt.includes('解析') && /材料1/.test(txt) && /第 1 题/.test(txt) && /参考答案/.test(txtP1) && /材料1/.test(txtP1) && /\[materialid\]/.test(txt) === false,
    'len=' + txt.length);
  execSync('pdftoppm -f 1 -l 1 -r 90 -png "' + pdfPath + '" "' + path.join(TMP, 'zy-page') + '"');

  // ---- E 取消「附带答案 / 附带解析」：复用同一窗口，材料+题干仍在 ----
  await p.locator('#controls button', { hasText: '导出 PDF' }).first().click();
  await p.waitForSelector('#pdfOptGo', { timeout: 8000 });
  await p.click('#pdfWithAns');
  await p.click('#pdfWithSol');
  await p.click('#pdfOptGo');
  let stripped = null;
  try {
    await popup.waitForFunction(() => {
      const d = document.querySelector('.doc');
      return d && d.querySelectorAll('.eq').length === 4 && d.querySelectorAll('.eq-ans').length === 0 && d.querySelectorAll('.eq-sol').length === 0;
    }, { timeout: 20000 });
    stripped = await popup.evaluate(() => ({
      eq: document.querySelectorAll('.eq').length,
      grid: document.querySelectorAll('.eq-grid').length,
      mats: document.querySelectorAll('.eq-left .eq-mat').length,
      q: document.querySelectorAll('.eq-right .eq-q').length,
      closed: window.closed,
    }));
  } catch (e) {}
  check('E1 取消答案/解析后复用同一窗口：只剩 4 题材料（5 段）+ 题干，答案与解析块消失',
    !!stripped && stripped.eq === 4 && stripped.grid === 4 && stripped.mats === 5 && stripped.q === 4,
    JSON.stringify(stripped));

  check('F1 全程无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '));

  console.log(fails === 0 ? '\n综应分区一致性回归：全部通过 ✅' : '\n有 ' + fails + ' 项失败 ❌');
  await b.close();
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
