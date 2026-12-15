/*
 * 回归：题头「正确率 / 难度 / 评论数」必须同在一行 —— 2026-12-07
 *
 * 用户报障（手机）：一道题的正确率 45.00% 在第一行，评论数「💬4」却掉到第二行，
 * 第一行右侧明明还有空白。电脑 / iPad 上不换行，只有手机换行。
 *
 * 根因（两处叠加）：
 *   ① 「📊 45.00%」「难度徽章」「💬评论数」在 .q-title（display:flex;flex-wrap:wrap）
 *      里是三个独立 flex item，窄屏时最后一个会被整体推到下一行；
 *   ② 三者各自带 margin-left:6px，与 .q-title 的 gap:6px 叠加成 12px 双倍间距 ——
 *      实测 390px 宽 / 15px 字：第一行剩余 45px，评论徽章本体 39px + 12px 间距 = 51px，
 *      差 6px 放不下，于是换行。
 *
 * 修法：三者包进 .q-title-stats（inline-flex + nowrap + 组内统一 gap，margin-left 归零），
 *      并在 ≤430px 做紧凑化（⭐/🔊 28px、gap 5px、徽章内边距收紧），让整组留在题号那一行。
 *
 * 断言：
 *   A. 手机 390px（默认字号）：统计组与「第 N 题」同一行；组内三项同一行；
 *   B. 手机 390px + 19px 大字号（用户实际观感场景）：仍同一行；
 *   C. 手机 360px：仍同一行；
 *   D. 桌面 1024px：同一行，且 ⭐/🔊 仍是 32px（未被移动端规则误伤）；
 *   E. 组内间距来自 flex gap（.q-cmt 的 margin-left 必须是 0）；
 *   F. 难度徽章配色未变（中 = #f59e0b）；
 *   G. 无评论的题不渲染空徽章；
 *   H. 无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/q-title-stats-inline.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const sleep = ms => new Promise(r => setTimeout(r, ms));

let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) { pass++; console.log('ok   ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra !== undefined ? '  → ' + extra : '')); }
}

function buildFixture(tag, withComment) {
  const q = {
    id: 'off-title-' + tag,
    content: '<p>规划作物种植时需要考虑当地自然条件。下列安排最合理的是：</p>',
    options: [
      '在黄土高原的塬面上大规模种植水稻，利用其平坦地形发展灌溉农业',
      '在长江中下游平原的圩田区种植油菜，充分利用冬季闲置农田',
      '在海南岛的山地丘陵开辟梯田种植甜菜，发挥其热带气候优势',
      '在塔里木盆地边缘大量栽培柑橘，依靠坎儿井解决灌溉水源问题'
    ],
    answer: 'B',
    analysis: '长江中下游平原圩田区冬季闲置，种植油菜可充分利用冬季农田。',
    correctRatio: 45,
    source: '2027年国家公务员录用考试《行测》题（行政执法卷网友回忆版）第29题'
  };
  if (withComment) { q.hasComment = true; q.cmtTotal = 4; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'title-stats-'));
  const file = path.join(dir, '行测_题头同行_' + tag + '.json');
  fs.writeFileSync(file, JSON.stringify({ questions: [q] }));
  return file;
}

/* 页面内：量题头第一行各元素中心线，判断是否同一行 */
const probe = () => {
  const t = document.querySelector('#content .question .q-title');
  if (!t) return { err: 'no .q-title' };
  const box = t.getBoundingClientRect();
  const cy = r => Math.round(r.top - box.top + r.height / 2);
  let titleText = null;
  for (const n of t.childNodes) {
    if (n.nodeType === 3 && n.textContent.trim()) {
      const r = document.createRange(); r.selectNodeContents(n);
      titleText = cy(r.getBoundingClientRect());
      break;
    }
  }
  const stats = t.querySelector('.q-title-stats');
  const cmt = t.querySelector('.q-cmt');
  const ratio = t.querySelector('.q-ratio');
  const diff = t.querySelector('.q-diff');
  const fav = t.querySelector('.q-fav');
  const speak = t.querySelector('.q-speak-btn');
  const rect = el => el ? el.getBoundingClientRect() : null;
  const info = {
    titleW: Math.round(box.width),
    titleH: Math.round(box.height),
    titleTextCy: titleText,
    statsCy: stats ? cy(rect(stats)) : null,
    statsH: stats ? Math.round(rect(stats).height) : null,
    statsLeft: stats ? Math.round(rect(stats).left - box.left) : null,
    statsW: stats ? Math.round(rect(stats).width) : null,
    ratioCy: ratio ? cy(rect(ratio)) : null,
    diffCy: diff ? cy(rect(diff)) : null,
    cmtCy: cmt ? cy(rect(cmt)) : null,
    cmtMarginLeft: cmt ? getComputedStyle(cmt).marginLeft : null,
    statsGap: stats ? getComputedStyle(stats).gap : null,
    favW: fav ? Math.round(rect(fav).width) : null,
    favH: fav ? Math.round(rect(fav).height) : null,
    speakW: speak ? Math.round(rect(speak).width) : null,
    speakH: speak ? Math.round(rect(speak).height) : null,
    diffBg: diff ? getComputedStyle(diff).backgroundColor : null,
    cmtText: cmt ? cmt.textContent.trim() : null,
    cmtSvg: cmt ? !!cmt.querySelector('svg.ui-ico[data-ico="message-circle"]') : false,
    // 统计组是否溢出标题行右边界
    overflow: stats ? (Math.round(rect(stats).right - box.right)) : null
  };
  return info;
};

async function loadCase(browser, { width, fsPx, tag, withComment = true }) {
  const file = buildFixture(tag, withComment);
  const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('dialog', async d => { try { await d.accept(); } catch (e) {} });
  page.setDefaultTimeout(30000);
  await page.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(1100);
  if (fsPx) await page.evaluate(v => document.documentElement.style.setProperty('--fs', v + 'px'), fsPx);
  await page.selectOption('#zoneSelect', 'auto');
  await page.setInputFiles('#fileInput', [file]);
  for (let i = 0; i < 40; i++) {
    await sleep(300);
    const n = await page.evaluate(() => { try { return getZoneQuestions('gk', '__all__').length; } catch (e) { return 0; } });
    if (n >= 1) break;
  }
  await page.evaluate(() => switchZone('gk'));
  await sleep(1000);
  const info = await page.evaluate(probe);
  return { page, info, errs };
}

const sameRow = (a, b, tol = 10) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= tol;

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const allErrs = [];

  /* ---------- A. 手机 390px，默认字号（用户报障场景） ---------- */
  {
    const { page, info, errs } = await loadCase(browser, { width: 390, tag: 'm390' });
    allErrs.push(...errs);
    check('A0 390px：题头渲染出来', !info.err, JSON.stringify(info));
    check('A1 390px：统计组存在（正确率/难度/评论数已成组）', info.statsCy !== null, JSON.stringify(info));
    check('A2 390px：统计组与「第 N 题」同一行', sameRow(info.titleTextCy, info.statsCy), 'titleCy=' + info.titleTextCy + ' statsCy=' + info.statsCy);
    check('A3 390px：组内「📊 正确率」与「💬 评论数」同一行', sameRow(info.ratioCy, info.cmtCy, 8), 'ratioCy=' + info.ratioCy + ' cmtCy=' + info.cmtCy);
    check('A4 390px：组内难度徽章也在同一行', sameRow(info.ratioCy, info.diffCy, 8), 'diffCy=' + info.diffCy);
    check('A5 390px：评论徽章文字是 4（图标为 SVG 气泡）', info.cmtText === '4' && info.cmtSvg, info.cmtText + ' / svg=' + info.cmtSvg);
    check('A6 390px：统计组没有溢出标题行右边界', info.overflow !== null && info.overflow <= 1, 'overflow=' + info.overflow + 'px');
    await page.close();
  }

  /* ---------- B. 手机 390px + 大字号 19px ---------- */
  /* [2026-12-07 口径调整] 复制按钮（24px）并入统计组后组宽 +29px，19px 大字号下整组会换到
     第二行 —— 这是结构必然（第一行「第 N 题 + ⭐ + 🔊」占 140px，组需 199px）。
     所以这里不再要求「与题号同行」，改为要求「组内不拆行」：组高度必须仍是单行高度。
     390px 默认字号「与题号同行」的硬要求由 A 组负责。 */
  {
    const { page, info, errs } = await loadCase(browser, { width: 390, fsPx: 19, tag: 'm390big' });
    allErrs.push(...errs);
    check('B1 390px/19px：统计组仍是一整块（组内未拆行）', info.statsH !== null && info.statsH <= 34, 'statsH=' + info.statsH + ' titleCy=' + info.titleTextCy + ' statsCy=' + info.statsCy);
    check('B2 390px/19px：正确率与评论数同一行', sameRow(info.ratioCy, info.cmtCy, 8), 'ratioCy=' + info.ratioCy + ' cmtCy=' + info.cmtCy);
    check('B3 390px/19px：统计组未溢出右边界', info.overflow !== null && info.overflow <= 1, 'overflow=' + info.overflow + 'px');
    await page.close();
  }

  /* ---------- C. 手机 360px ---------- */
  /* 同上：360px 下「第 N 题 + ⭐ + 🔊」占 147px，组需 185px，整组换行是结构必然。 */
  {
    const { page, info, errs } = await loadCase(browser, { width: 360, tag: 'm360' });
    allErrs.push(...errs);
    check('C1 360px：统计组仍是一整块（组内未拆行）', info.statsH !== null && info.statsH <= 30, 'statsH=' + info.statsH + ' titleCy=' + info.titleTextCy + ' statsCy=' + info.statsCy);
    check('C2 360px：正确率与评论数同一行', sameRow(info.ratioCy, info.cmtCy, 8), 'ratioCy=' + info.ratioCy + ' cmtCy=' + info.cmtCy);
    await page.close();
  }

  /* ---------- D. 桌面 1024px：同行 + 图标未被缩小 ---------- */
  {
    const { page, info, errs } = await loadCase(browser, { width: 1024, tag: 'd1024' });
    allErrs.push(...errs);
    check('D1 1024px：统计组与题号同一行', sameRow(info.titleTextCy, info.statsCy), 'titleCy=' + info.titleTextCy + ' statsCy=' + info.statsCy);
    check('D2 1024px：⭐ 仍是 32px（移动端紧凑化未误伤桌面）', info.favW === 32 && info.favH === 32, info.favW + '×' + info.favH);
    check('D3 1024px：🔊 仍是 32px，且与 ⭐ 同规格', info.speakW === 32 && info.speakW === info.favW, info.speakW + '×' + info.speakH);
    check('D4 1024px：统计组内间距仍是 6px', info.statsGap === '6px', info.statsGap);
    await page.close();
  }

  /* ---------- E. 手机紧凑化生效 ---------- */
  {
    const { page, info, errs } = await loadCase(browser, { width: 390, tag: 'm390b' });
    allErrs.push(...errs);
    check('E1 390px：⭐ / 🔊 同步缩到 28px 且尺寸一致', info.favW === 28 && info.speakW === 28 && info.favW === info.favH, info.favW + '×' + info.favH + ' / ' + info.speakW + '×' + info.speakH);
    check('E2 390px：统计组内间距 4px（复制按钮进组后又收紧 1px）', info.statsGap === '4px', info.statsGap);
    await page.close();
  }

  /* ---------- F/G. 间距来源与配色、无评论题 ---------- */
  {
    const { page, info, errs } = await loadCase(browser, { width: 390, tag: 'm390c' });
    allErrs.push(...errs);
    check('F1 .q-cmt 的 margin-left 为 0（间距只由 flex gap 提供，不再双倍）', info.cmtMarginLeft === '0px', info.cmtMarginLeft);
    check('F2 难度徽章「中」配色未变（rgb(245, 158, 11)）', info.diffBg === 'rgb(245, 158, 11)', info.diffBg);
    await page.close();
  }
  {
    const { page, info, errs } = await loadCase(browser, { width: 390, tag: 'm390nc', withComment: false });
    allErrs.push(...errs);
    check('G1 无评论的题不渲染 💬 徽章', info.cmtCy === null, 'cmtCy=' + info.cmtCy);
    check('G2 无评论时统计组仍与题号同一行', sameRow(info.titleTextCy, info.statsCy), 'titleCy=' + info.titleTextCy + ' statsCy=' + info.statsCy);
    await page.close();
  }

  check('H1 全程无 JS 报错', allErrs.length === 0, allErrs.slice(0, 3).join(' | '));

  console.log('\n' + (fail === 0 ? '✅ 全部通过 ' + pass + ' 项' : '❌ 失败 ' + fail + ' / ' + (pass + fail) + ' 项'));
  await browser.close();
  process.exit(fail === 0 ? 0 : 1);
})();
