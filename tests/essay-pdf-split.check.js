/**
 * 回归：申论「导出 PDF」排版 —— 左材料 / 右题干 + 参考答案 + 解析（2026-12-15）
 * 用户反馈：申论导出的 PDF 只有题干，没有材料也没有答案。
 * 根因：pdfQuestionHtml 只读 item.material / item.solution / 选项答案字母，申论题这三项全空
 *       （材料在整卷 _materials + [materialid] 引用；答案在 solutionAccessories 的 reference / demonstrate）。
 * 修复：新增 pdfEssayQuestionHtml —— 与做题界面（renderShenLunPaper）同款结构：
 *       题头（真实题号 / 分值 / 试卷名 / 年份·话题 / 根据材料N）→ 两栏 table：
 *       左栏 = 本题引用的材料（材料N + 正文，[materialid] 转成「材料N」）；
 *       右栏 = 题干 + 参考答案 + 解析（选项弹窗的「附带答案 / 附带解析」仍分别可控）。
 *
 * 断言：
 *   A. 每道申论题一块 .eq，含两栏 table（td.eq-left / td.eq-right）；
 *   B. 左栏只放本题引用的材料（与页面 .essay-split-left 材料数一致，如首题 3 段：材料5–7），
 *      不含题干；右栏含题干 + 参考答案 + 解析，不含材料正文；无 [materialid] 残留；
 *   C. 屏幕 1400px：左右同排、等宽、不溢出；390px：退回上下堆叠、不溢出（与做题界面一致）；
 *   D. 打印成 A4 PDF：页数正常、全文包含材料/题干/参考答案/解析原文，第一页即为左右两栏并排；
 *   E. 取消「附带答案 / 附带解析」再导出：只保留材料 + 题干，.eq-ans / .eq-sol 消失；
 *   F. 全程无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/essay-pdf-split.check.js
 */
const { chromium } = require('playwright');
const { execSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SL_DIR = '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/总库/申论总库';
const TMP = path.join(os.tmpdir(), 'essay-pdf-split-test');
const sleep = ms => new Promise(r => setTimeout(r, ms));

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};

function buildFixture() {
  const files = fs.readdirSync(SL_DIR).filter(f => /^申论_.*\.json$/.test(f)).sort();
  for (const f of files) {
    let data;
    try { data = JSON.parse(fs.readFileSync(path.join(SL_DIR, f), 'utf8')); } catch (e) { continue; }
    const paper = (data.papers || []).find(p => Array.isArray(p.fullData) && p.fullData.length >= 2 && (p.materials || []).length >= 2);
    if (!paper) continue;
    fs.mkdirSync(TMP, { recursive: true });
    const out = path.join(TMP, '申论PDF_1卷.json');
    fs.writeFileSync(out, JSON.stringify({ meta: data.meta, papers: [paper] }));
    return { file: out, paper };
  }
  return null;
}

(async () => {
  const fx = buildFixture();
  if (!fx) { console.error('申论总库里没找到可用的卷'); process.exit(2); }
  console.log('测试用卷：' + fx.paper.paperName + '（' + fx.paper.fullData.length + '题 / ' + fx.paper.materials.length + '材料）');

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  const dialogs = [];
  p.on('dialog', async d => { dialogs.push(d.message()); await d.dismiss(); });

  await p.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(1500);
  await p.setInputFiles('#fileInput', [fx.file]);
  for (let i = 0; i < 120; i++) { await sleep(300); if (await p.evaluate(() => getZoneQuestions('sl', '__all__').length) > 0) break; }
  await p.evaluate(() => switchZone('sl'));
  await sleep(1500);
  await p.evaluate(() => essaySetView('list'));
  await sleep(1200);
  /* [UI 2026-12-21] 列表视图改为「试卷卡 + 紧凑题目行」，展开第一道题的 .essay-row 才能看到完整分栏题卡 */
  await p.evaluate(() => { const d = document.querySelector('.essay-paper-group'); if (d) d.open = true; const r = document.querySelector('.essay-row'); if (r) r.open = true; });
  await sleep(600);

  const onPage = await p.evaluate(() => {
    const sp = document.querySelector('.essay-split');
    return {
      n: filteredQuestions.length,
      firstMats: sp ? sp.querySelectorAll('.essay-split-left .q-material').length : -1,
      firstMatLabels: sp ? Array.from(sp.querySelectorAll('.essay-split-left .q-material strong')).map(e => e.textContent.trim()) : [],
    };
  });
  check('页面做题界面渲染出首题的左右分栏与引用材料', onPage.n >= 2 && onPage.firstMats >= 1,
    JSON.stringify(onPage));

  // ---- 第一次导出（默认附带答案 + 解析） ----
  await p.locator('#controls button', { hasText: '导出 PDF' }).first().click();
  await p.waitForSelector('#pdfOptGo', { timeout: 8000 });
  const [popup] = await Promise.all([
    p.waitForEvent('popup', { timeout: 25000 }),
    p.click('#pdfOptGo')
  ]);
  await popup.waitForSelector('.doc .eq', { timeout: 20000 });
  await sleep(400);

  const info = await popup.evaluate(() => {
    const doc = document.querySelector('.doc');
    const eqs = Array.from(doc.querySelectorAll('.eq'));
    const first = eqs[0];
    const fl = first ? first.querySelector('.eq-left') : null;
    const fr = first ? first.querySelector('.eq-right') : null;
    return {
      eqs: eqs.length,
      grids: doc.querySelectorAll('.eq-grid').length,
      ans: doc.querySelectorAll('.eq-ans').length,
      sol: eqs.filter(eq => Array.from(eq.querySelectorAll('.eq-sol')).some(s => (s.querySelector('.eq-sol-body') || s).innerText.trim().length > 0)).length,
      firstMats: first ? first.querySelectorAll('.eq-left .eq-mat').length : -1,
      firstMatLabels: first ? Array.from(first.querySelectorAll('.eq-left .eq-mat strong')).map(e => e.textContent.trim()) : [],
      leftText: fl ? fl.innerText : '',
      rightText: fr ? fr.innerText : '',
      leftHasQContent: !!(fl && fl.querySelector('.q-content')),
      rightHasMat: !!(fr && fr.querySelector('.eq-mat')),
      firstHead: first ? first.querySelector('.eq-head').innerText.replace(/\n+/g, ' | ') : '',
      rawMarker: /\[materialid\]/.test(doc.innerHTML),
      titleHasPaper: doc.innerText.indexOf('申论') === 0,
      htmlLen: doc.innerHTML.length,
    };
  });
  check('A1 每题一块 .eq 且都套了左右两栏 table（.eq-grid）',
    info.eqs === onPage.n && info.grids === onPage.n, info.eqs + ' / ' + info.grids + ' vs ' + onPage.n);
  check('A2 首题左栏材料数与页面做题界面一致（只排本题引用材料，不是整卷全部）',
    info.firstMats === onPage.firstMats && info.firstMats >= 1,
    'pdf=' + info.firstMats + ' page=' + onPage.firstMats + ' ' + JSON.stringify(info.firstMatLabels));
  check('A3 左栏只有材料（无题干 .q-content），右栏只有题/答/析（无 .eq-mat）',
    info.leftHasQContent === false && info.rightHasMat === false,
    JSON.stringify({ leftHasQContent: info.leftHasQContent, rightHasMat: info.rightHasMat }));
  check('B1 左栏包含材料标题与材料正文原文',
    /材料5/.test(info.leftText) && /去年国庆期间/.test(info.leftText) && /材料6/.test(info.leftText),
    info.leftText.slice(0, 80).replace(/\n/g, ' '));
  check('B2 右栏包含题干、参考答案与解析',
    /请对两市的做法进行分析比较/.test(info.rightText)
      && /参考答案/.test(info.rightText) && /相同点/.test(info.rightText)
      && /解析/.test(info.rightText) && /第一步——审题/.test(info.rightText),
    info.rightText.slice(0, 140).replace(/\n/g, ' '));
  check('B3 全部题目都有参考答案与解析', info.ans === onPage.n && info.sol === onPage.n,
    'ans=' + info.ans + ' sol=' + info.sol + ' n=' + onPage.n);
  check('B4 题头含真实题号 / 分值 / 试卷名 / 根据材料N',
    /第 1 题/.test(info.firstHead) && /20 分/.test(info.firstHead)
      && info.firstHead.includes(fx.paper.paperName) && /根据材料5/.test(info.firstHead),
    info.firstHead);
  check('B5 [materialid] 标记全部转为「材料N」，无原始标记残留', info.rawMarker === false, String(info.rawMarker));

  // ---- C1 1400px 屏幕：左右并排、等宽、不溢出 ----
  const geo = await popup.evaluate(() => {
    const g = document.querySelector('.eq-grid');
    const l = g.querySelector('.eq-left').getBoundingClientRect();
    const r = g.querySelector('.eq-right').getBoundingClientRect();
    const doc = document.querySelector('.doc').getBoundingClientRect();
    return {
      sameRow: Math.abs(l.top - r.top) <= 2,
      lw: Math.round(l.width), rw: Math.round(r.width),
      adjacent: Math.abs(r.left - l.right) <= 2,
      leftInside: l.left >= doc.left - 1 && r.right <= doc.right + 1,
      sw: document.documentElement.scrollWidth, vw: innerWidth,
    };
  });
  check('C1 1400px：左右同排、等宽（差 ≤6px）、相邻且都在版心内、无横向溢出',
    geo.sameRow && Math.abs(geo.lw - geo.rw) <= 6 && geo.adjacent && geo.leftInside && geo.sw <= geo.vw,
    JSON.stringify(geo));

  // ---- C2 390px 手机屏：与做题界面一致退回上下堆叠，不溢出 ----
  await popup.setViewportSize({ width: 390, height: 844 });
  await sleep(350);
  const narrow = await popup.evaluate(() => {
    const g = document.querySelector('.eq-grid');
    const l = g.querySelector('.eq-left');
    const r = g.querySelector('.eq-right');
    const lr = l.getBoundingClientRect(), rr = r.getBoundingClientRect();
    return {
      disp: getComputedStyle(l).display,
      stacked: rr.top >= lr.bottom - 1,
      lw: Math.round(lr.width), rw: Math.round(rr.width),
      sw: document.documentElement.scrollWidth, vw: innerWidth,
    };
  });
  check('C2 390px：两栏退回上下堆叠（材料在上、题目在下）且不横向溢出',
    narrow.disp === 'block' && narrow.stacked && narrow.sw <= narrow.vw,
    JSON.stringify(narrow));
  await popup.setViewportSize({ width: 1400, height: 900 });
  await sleep(300);

  // ---- D 打印成 A4 PDF：内容完整、两栏并排 ----
  const html = await popup.content();
  const neutral = html.replace(/window\.print\(\)/g, 'void 0');
  const p2 = await b.newPage();
  await p2.setContent(neutral, { waitUntil: 'load' });
  await sleep(600);
  const pdfPath = path.join(TMP, '申论-左材料右题答析.pdf');
  await p2.pdf({ path: pdfPath, format: 'A4', printBackground: true });
  await p2.close();
  let pages = -1;
  try {
    const meta = execSync('pdfinfo "' + pdfPath + '"', { encoding: 'utf8' });
    const m = meta.match(/Pages:\s+(\d+)/);
    if (m) pages = +m[1];
  } catch (e) {}
  let txt = '', txtP1 = '';
  try {
    txt = execSync('pdftotext -layout "' + pdfPath + '" -', { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    txtP1 = execSync('pdftotext -f 1 -l 1 -layout "' + pdfPath + '" -', { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  } catch (e) {}
  check('D1 A4 打印成 PDF 成功且多页（4 题含 9 段材料/长解析）', pages >= 2, 'pages=' + pages);
  check('D2 PDF 全文含材料正文 / 题干 / 参考答案 / 解析原文',
    /材料5/.test(txt) && /去年国庆期间/.test(txt) && /请对两市的做法进行分析比较/.test(txt)
      && /参考答案/.test(txt) && /相同点/.test(txt) && /解析/.test(txt) && /第一步——审题/.test(txt),
    'len=' + txt.length);
  check('D3 PDF 无 [materialid] 原始标记残留', txt.indexOf('[materialid]') === -1);
  check('D4 PDF 第 1 页即为左右两栏：左栏「材料5」与右栏题干在同一行',
    /材料5\s+给定资料材料5—材料7/.test(txtP1), (txtP1.split('\n').find(l => /材料5/.test(l)) || '').slice(0, 70));

  // ---- E 取消「附带答案 / 附带解析」：复用同一窗口，材料与题干仍在 ----
  await p.locator('#controls button', { hasText: '导出 PDF' }).first().click();
  await p.waitForSelector('#pdfOptGo', { timeout: 8000 });
  await p.click('#pdfWithAns');
  await p.click('#pdfWithSol');
  await p.click('#pdfOptGo');
  let stripped = null;
  try {
    await popup.waitForFunction(() => {
      const d = document.querySelector('.doc');
      return d && d.querySelectorAll('.eq').length > 0 && d.querySelectorAll('.eq-ans').length === 0 && d.querySelectorAll('.eq-sol').length === 0;
    }, { timeout: 20000 });
    stripped = await popup.evaluate(() => ({
      eq: document.querySelectorAll('.eq').length,
      grid: document.querySelectorAll('.eq-grid').length,
      mats: document.querySelectorAll('.eq-left .eq-mat').length,
      q: document.querySelectorAll('.eq-right .eq-q').length,
      ans: document.querySelectorAll('.eq-ans').length,
      sol: document.querySelectorAll('.eq-sol').length,
    }));
  } catch (e) {}
  check('E1 取消答案/解析后：只剩材料 + 题干（.eq-ans / .eq-sol 消失，材料与题干仍在）',
    !!stripped && stripped.eq === onPage.n && stripped.grid === onPage.n && stripped.mats >= onPage.n && stripped.q === onPage.n,
    JSON.stringify(stripped));

  check('F1 全程无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '));
  check('F2 无阻断性弹窗（未弹「没有题目」等）',
    !dialogs.some(t => /没有题目|无需导出|拦截/.test(t)), JSON.stringify(dialogs).slice(0, 120));

  await b.close();
  console.log(fails === 0 ? '\n全部通过' : '\n失败 ' + fails + ' 项');
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('FAIL:', e.stack || e.message); process.exit(1); });
