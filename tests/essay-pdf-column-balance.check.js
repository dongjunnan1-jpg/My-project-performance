/**
 * 回归：申论/综应导出 PDF 两栏均衡 —— 左栏材料先排完、右栏长解析/长答案留下大片空白（2026-12-15）
 *
 * 用户反馈：左侧材料已经结束，但右侧解析很长，导致左侧下方空出一大片。
 * 修复（index.html PDF_PRINT_JS 的 balanceEssayColumns + PDF_CSS）：
 *   ① 打印前按 A4 版心（725.7px，手机屏幕 ≤640px 也强制两栏实测）量每题左右真实内容高度；
 *   ② 右栏比左栏高 >36px 时，把「解析」末尾段落逐段移到表格下方通栏 .eq-sol-tail
 *      （标题「💡 解析（续）」），直到右栏不高于左栏；解析全部移走则删掉右栏空 .eq-sol，
 *      通栏标题为「💡 解析」；
 *   ③ 解析移完（或本来没有解析）后右栏仍比左栏高 >90px（说明是参考答案过长），
 *      整块 .eq-ans 也移到表格下方、解析通栏之前（标题仍「📖 参考答案」）；
 *   ④ 只挪段落/整块、不截断文字；解析块另有 .eq-sol-body 包裹，答题/解析选项开关不变。
 *
 * 测试卷：从综应总库自动挑选一份 4 题、无图、每题解析明显长于材料且右栏会溢出的真实试卷。
 * 断言：
 *   A. 桌面导出后 html.pdf-balanced、测量类已移除；4 题每题右栏内容高度 ≤ 左栏高度（+4px），无左栏空白；
 *   B. 至少 3 题产生通栏 .eq-sol-tail（且存在「解析（续）」），解析通栏宽度≈表格全宽；
 *      解析段落总数与原始题目一致（不丢段落）；答案末尾/解析末尾原文均存在；
 *   C. 触发「参考答案过长」的题目：.eq-ans 被移到表格下方且在解析通栏之前；未触发的仍在右栏；
 *      部分题保留右栏解析 + 续排、部分题解析整体通栏删除右栏 .eq-sol；
 *   D. A4 PDF：页数 ≤ 10（旧版同卷 11 页），全文含 4 题头、参考答案、解析（续）与原文末尾，
 *      第 1 页仍为左右两栏并排；
 *   E. 手机 390px 导出也生效（测量阶段强制两栏）：≥3 个通栏、答案块移动、屏幕堆叠且不横向溢出；
 *   F. 全程无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/essay-pdf-column-balance.check.js
 */
const { chromium } = require('playwright');
const { execSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const ZY_ALL = '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/总库/综应题目/综应_全地区_带材料_合并_1375题.json';
const TMP = path.join(os.tmpdir(), 'essay-pdf-column-balance');
const sleep = ms => new Promise(r => setTimeout(r, ms));

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};

const stripHtml = s => String(s || '')
  .replace(/<[^>]*>/g, '')
  .replace(/&nbsp;/g, ' ')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/\s+/g, '');

function buildFixture() {
  if (!fs.existsSync(ZY_ALL)) return null;
  const data = JSON.parse(fs.readFileSync(ZY_ALL, 'utf8'));
  const by = {};
  (data.questions || []).forEach(q => {
    if (q && q._paperName && Array.isArray(q._materials) && q._materials.length) {
      (by[q._paperName] = by[q._paperName] || []).push(q);
    }
  });
  let best = null, prefer = null;
  for (const name of Object.keys(by)) {
    const qs = by[name];
    if (qs.length !== 4) continue;
    const items = qs.map(q => {
      const refs = new Set();
      (q.accessories || []).forEach(a => (a.materialIndexes || []).forEach(id => refs.add(String(id))));
      if (!refs.size) return null;
      const mats = q._materials.filter(m => m && refs.has(String(m.id)) && m.content);
      if (!mats.length || mats.some(m => /<img\b/i.test(String(m.content)))) return null;
      const ref = (q.solutionAccessories || []).find(s => s.label === 'reference');
      const dem = (q.solutionAccessories || []).find(s => s.label === 'demonstrate');
      if (!ref || !dem) return null;
      const refPlain = stripHtml(ref.content), demPlain = stripHtml(dem.content);
      const ml = mats.reduce((n, m) => n + stripHtml(m.content).length, 0);
      const al = refPlain.length, sl = demPlain.length;
      if (ml < 200 || sl < ml * 1.5) return null;
      return {
        ml, al, sl,
        refEnd: refPlain.slice(-14), demEnd: demPlain.slice(-14),
        blocks: (String(dem.content).match(/<(p|div|table|ul|ol|h[1-6]|img|blockquote|pre)\b/gi) || []).length,
      };
    });
    if (items.some(x => !x)) continue;
    const ratio = items.reduce((n, x) => n + (x.al + x.sl) / x.ml, 0) / 4;
    if (!best || ratio > best.ratio) best = { name, qs, items, ratio };
    /* 已知这份卷会同时出现「解析部分留右栏+续排」「解析整块通栏」「参考答案太长移到通栏」三种分支 */
    if (/2023年8月全国事业单位联考B类/.test(name)) prefer = { name, qs, items, ratio };
  }
  best = prefer || best;
  if (!best) return null;
  fs.mkdirSync(TMP, { recursive: true });
  const out = path.join(TMP, '综应_两栏均衡测试卷.json');
  fs.writeFileSync(out, JSON.stringify({ part: 'zy', questions: best.qs, materialsByPaper: {} }));
  return {
    file: out,
    name: best.name,
    ratio: best.ratio,
    solBlocks: best.items.reduce((n, x) => n + x.blocks, 0),
    refEnds: best.items.map(x => x.refEnd),
    demEnds: best.items.map(x => x.demEnd),
  };
}

async function openExport(b, width, height, fx) {
  const ctx = await b.newContext({ viewport: { width, height } });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { try { await d.dismiss(); } catch (e) {} });
  await p.goto(APP, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await sleep(1500);
  await p.setInputFiles('#fileInput', [fx.file]);
  for (let i = 0; i < 120; i++) { await sleep(300); if (await p.evaluate(() => getZoneQuestions('zy', '__all__').length) >= 4) break; }
  await p.evaluate(() => switchZone('zy'));
  await sleep(1500);
  await p.evaluate(() => essaySetView('list'));
  await sleep(1000);
  /* [UI 2026-12-21] 列表视图改为「试卷卡 + 紧凑题目行」，展开第一道题的 .essay-row 才能看到完整分栏题卡 */
  await p.evaluate(() => { const d = document.querySelector('.essay-paper-group'); if (d) d.open = true; const r = document.querySelector('.essay-row'); if (r) r.open = true; });
  await sleep(600);
  await p.locator('#controls button', { hasText: '导出 PDF' }).first().click();
  await p.waitForSelector('#pdfOptGo', { timeout: 8000 });
  const [popup] = await Promise.all([
    p.waitForEvent('popup', { timeout: 25000 }),
    p.click('#pdfOptGo')
  ]);
  await popup.waitForSelector('.doc .eq', { timeout: 20000 });
  await popup.waitForFunction(() => document.documentElement.classList.contains('pdf-balanced'), { timeout: 15000 }).catch(() => {});
  await sleep(500);
  return { ctx, p, popup, errs };
}

(async () => {
  const fx = buildFixture();
  if (!fx) { console.error('综应测试卷没找到可用的 4 题无图长解析试卷'); process.exit(2); }
  console.log('测试用卷：' + fx.name + '（右/左原文长度比约 ' + fx.ratio.toFixed(1) + '，解析块 ' + fx.solBlocks + ' 个）');

  const b = await chromium.launch({ channel: 'chrome' });

  // ================= 桌面 1400px =================
  const D = await openExport(b, 1400, 950, fx);
  const info = await D.popup.evaluate(() => {
    const doc = document.querySelector('.doc');
    const eqs = Array.from(doc.querySelectorAll('.eq'));
    const rows = eqs.map(eq => {
      const L = eq.querySelector('.eq-left-in'), R = eq.querySelector('.eq-right-in');
      const grid = eq.querySelector('.eq-grid');
      const tail = eq.querySelector('.eq-sol-tail');
      return {
        lh: L ? L.getBoundingClientRect().height : 0,
        rh: R ? R.getBoundingClientRect().height : 0,
        tails: eq.querySelectorAll('.eq-sol-tail').length,
        tailHead: tail && tail.querySelector('.eq-h') ? tail.querySelector('.eq-h').textContent : '',
        tailW: tail ? tail.getBoundingClientRect().width : 0,
        gridW: grid ? grid.getBoundingClientRect().width : 0,
        ansDirect: Array.from(eq.children).some(c => c.classList.contains('eq-ans')),
        rightHasAns: !!(R && R.querySelector('.eq-ans')),
        rightHasSol: !!(R && R.querySelector('.eq-sol')),
        tailHasBody: !!(tail && tail.querySelector('.eq-sol-body') && tail.querySelector('.eq-sol-body').children.length),
        order: Array.from(eq.children).map(c => c.className),
      };
    });
    return {
      balanced: document.documentElement.classList.contains('pdf-balanced'),
      measuringGone: !document.documentElement.classList.contains('pdf-measuring'),
      eqs: eqs.length,
      rows,
      solBlocks: doc.querySelectorAll('.eq-sol-body > *').length,
      ansCount: doc.querySelectorAll('.eq-ans').length,
      contHeads: Array.from(doc.querySelectorAll('.eq-h')).filter(h => /解析（续）/.test(h.textContent)).length,
      text: doc.innerText.replace(/\s+/g, ''),
    };
  });

  check('A1 导出排版页已完成均衡（html.pdf-balanced，测量类已清理），4 题都在',
    info.balanced && info.measuringGone && info.eqs === 4, JSON.stringify({ balanced: info.balanced, gone: info.measuringGone, eqs: info.eqs }));
  /* 按打印版心（html.pdf-measuring 强制 725.7px 两栏）复核左右真实内容高度，与 A4 打印一致 */
  const printRows = await D.popup.evaluate(() => {
    const root = document.documentElement;
    root.classList.add('pdf-measuring');
    const rows = Array.from(document.querySelectorAll('.eq')).map(eq => {
      const L = eq.querySelector('.eq-left-in'), R = eq.querySelector('.eq-right-in');
      return { l: L ? L.getBoundingClientRect().height : 0, r: R ? R.getBoundingClientRect().height : 0 };
    });
    root.classList.remove('pdf-measuring');
    return rows;
  });
  const badHeights = printRows.map((r, i) => ({ i: i + 1, l: Math.round(r.l), r: Math.round(r.r) })).filter(x => x.r > x.l + 4);
  check('A2 打印版心下每题右栏内容高度 ≤ 左栏（+4px）——左栏下方不再有整片空白', badHeights.length === 0,
    JSON.stringify(printRows.map((r, i) => ({ i: i + 1, l: Math.round(r.l), r: Math.round(r.r) }))));
  const tailRows = info.rows.filter(r => r.tails > 0);
  check('B1 ≥3 题生成了通栏解析续排 .eq-sol-tail 且非空，「解析（续）」标题存在',
    tailRows.length >= 3 && tailRows.every(r => r.tailHasBody) && info.contHeads >= 1,
    'tails=' + tailRows.length + ' contHeads=' + info.contHeads);
  check('B2 通栏解析块宽度 ≈ 表格全宽（不是半栏）',
    tailRows.length >= 3 && tailRows.every(r => r.tailW >= r.gridW * 0.95),
    JSON.stringify(tailRows.map(r => Math.round(r.tailW) + '/' + Math.round(r.gridW))));
  check('B3 解析段落总数与原始题目一致（搬移不丢段）',
    info.solBlocks === fx.solBlocks, 'got=' + info.solBlocks + ' expected=' + fx.solBlocks);
  check('B4 4 题答案解析原文末尾均在（无截断）',
    fx.refEnds.every(s => info.text.includes(s)) && fx.demEnds.every(s => info.text.includes(s)) && info.ansCount === 4,
    JSON.stringify({ ans: info.ansCount, refEnds: fx.refEnds.map(s => info.text.includes(s)), demEnds: fx.demEnds.map(s => info.text.includes(s)) }));

  const ansMovedRows = info.rows.filter(r => r.ansDirect);
  const partialRows = info.rows.filter(r => r.rightHasSol);
  const fullMoveRows = info.rows.filter(r => r.tails > 0 && !r.rightHasSol);
  const orderBad = ansMovedRows.filter(r => {
    const gi = r.order.findIndex(c => /\beq-grid\b/.test(c));
    const ai = r.order.findIndex(c => c === 'eq-ans');
    const ti = r.order.findIndex(c => /eq-sol-tail/.test(c));
    return !(gi >= 0 && ai > gi && ti > ai);
  });
  check('C1 参考答案过长的题：.eq-ans 整块移到表格下方、且在解析通栏之前；其它题答案仍在右栏',
    ansMovedRows.length >= 1 && ansMovedRows.length <= 3 && orderBad.length === 0 && info.rows.some(r => r.rightHasAns),
    'moved=' + ansMovedRows.length + ' rightAns=' + info.rows.filter(r => r.rightHasAns).length + ' orderBad=' + orderBad.length);
  check('C2 同时存在「右栏留部分解析 + 续排通栏」与「解析整体移走（右栏无 .eq-sol）」两类题',
    partialRows.length >= 1 && fullMoveRows.length >= 1,
    'partial=' + partialRows.length + ' fullMove=' + fullMoveRows.length);

  // ---- D A4 PDF ----
  await D.popup.setViewportSize({ width: 1400, height: 900 });
  await sleep(300);
  const html = await D.popup.content();
  const neutral = html.replace(/window\.print\(\)/g, 'void 0');
  const p2 = await b.newPage();
  await p2.setContent(neutral, { waitUntil: 'load' });
  await sleep(700);
  const pdfPath = path.join(TMP, '综应-两栏均衡.pdf');
  await p2.pdf({ path: pdfPath, format: 'A4', printBackground: true });
  await p2.close();
  let pages = -1, txt = '', txtP1 = '';
  try {
    const meta = execSync('pdfinfo "' + pdfPath + '"', { encoding: 'utf8' });
    const m = meta.match(/Pages:\s+(\d+)/);
    if (m) pages = +m[1];
    txt = execSync('pdftotext -layout "' + pdfPath + '" -', { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }).replace(/\s+/g, '');
    txtP1 = execSync('pdftotext -f 1 -l 1 -layout "' + pdfPath + '" -', { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }).replace(/\s+/g, '');
  } catch (e) {}
  check('D1 A4 PDF 页数 ≤ 10（同卷旧版 11 页，均衡后更紧凑）', pages >= 5 && pages <= 10, 'pages=' + pages);
  check('D2 PDF 全文含 4 个题头 / 参考答案 / 解析（续）及答案解析原文末尾',
    (txt.match(/第1题/g) || []).length >= 4 && txt.includes('参考答案') && txt.includes('解析（续）')
      && fx.demEnds.every(s => txt.includes(s)) && fx.refEnds.every(s => txt.includes(s)),
    'heads=' + (txt.match(/第1题/g) || []).length + ' len=' + txt.length);
  check('D3 PDF 第 1 页仍为左右两栏（材料1 + 题干/参考答案 + 解析）',
    /材料1/.test(txtP1) && /参考答案/.test(txtP1) && /解析/.test(txtP1), (txtP1.slice(0, 60)));
  execSync('pdftoppm -f 1 -l 2 -r 85 -png "' + pdfPath + '" "' + path.join(TMP, 'balance-page') + '"');
  check('F1 桌面导出无 JS 报错', D.errs.length === 0, D.errs.slice(0, 3).join(' | '));
  await D.ctx.close();

  // ================= 手机 390px =================
  const M = await openExport(b, 390, 844, fx);
  const minfo = await M.popup.evaluate(() => {
    const doc = document.querySelector('.doc');
    const eqs = Array.from(doc.querySelectorAll('.eq'));
    const firstGrid = doc.querySelector('.eq-grid');
    return {
      balanced: document.documentElement.classList.contains('pdf-balanced'),
      measuringGone: !document.documentElement.classList.contains('pdf-measuring'),
      tails: doc.querySelectorAll('.eq-sol-tail').length,
      ansMoved: eqs.filter(eq => Array.from(eq.children).some(c => c.classList.contains('eq-ans'))).length,
      sw: document.documentElement.scrollWidth, vw: innerWidth,
      gridDisplay: firstGrid ? getComputedStyle(firstGrid).display : null,
      tailW: Math.round(doc.querySelector('.eq-sol-tail').getBoundingClientRect().width),
      docW: Math.round(doc.getBoundingClientRect().width),
    };
  });
  check('E1 手机 390px 导出也完成均衡：≥3 通栏解析、答案块移动；屏幕预览仍上下堆叠且不横向溢出',
    minfo.balanced && minfo.measuringGone && minfo.tails >= 3 && minfo.ansMoved >= 1
      && minfo.gridDisplay === 'block' && minfo.sw <= minfo.vw && minfo.tailW >= minfo.docW * 0.9,
    JSON.stringify(minfo));
  check('F2 手机导出无 JS 报错', M.errs.length === 0, M.errs.slice(0, 3).join(' | '));
  await M.ctx.close();

  await b.close();
  console.log(fails === 0 ? '\n两栏均衡回归：全部通过 ✅' : '\n有 ' + fails + ' 项失败 ❌');
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
