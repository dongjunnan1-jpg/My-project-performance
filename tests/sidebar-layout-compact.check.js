/**
 * 回归：右侧栏整体紧凑统一（2026-12-16 用户要求，沿用计时统计卡风格）
 *
 * 用户要求：计时统计卡布局很满意，把整个右侧边栏的功能布局都按这个风格优化整理。
 * 目标（与「计时统计」卡对齐）：
 *   ① 每块功能只有一层白底圆角卡片：8px 10px 9px 内边距、10px 间距、1px #e2e8f0 边框；
 *      标题行 / 网格 / 状态行 / 滑块行 / 统计列表 内部不再套第二层边框盒（旧版每个标题都是独立边框盒）；
 *   ② 卡片头一行：左标题 + 右侧小操作/状态（RESET / 全部分区已做 N 题 / 就绪）与标题同一行；
 *   ③ 专项训练 / 智能组卷按钮统一 36px 高、两列等宽、不换行不溢出；
 *   ④ 背景音 38px 规格不变（sound-button-uniform 守）；页面总高度明显收紧（< 1450px，旧 ~1900px）；
 *   ⑤ 320 窄屏无横向溢出；
 *   ⑥ 全程无 JS 报错。
 *
 * 跑法：NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/sidebar-layout-compact.check.js
 */
const { chromium } = require('playwright');
const path = require('node:path');
const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function runCase(label, w, h) {
  console.log('\n[' + label + ']');
  const b = await chromium.launch({ channel: 'chrome' });
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => {
    try { localStorage.setItem('qz_timer_data', JSON.stringify({ answered: 12, totalSec: 19 * 60 + 44, startedAt: Date.now(), questionStart: 0 })); } catch (e) {}
  });
  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(3200);
  await p.evaluate(() => {
    if (typeof forceFixSidebar === 'function') forceFixSidebar();
    try { renderReviewStats(); } catch (e) {}
    if (typeof forceFixSidebar === 'function') forceFixSidebar();
    openSidebar();
  });
  await sleep(700);
  // 造两条做题统计行（在异步刷新完成后再注入），验证有数据时同样紧凑
  await p.evaluate(() => {
    const rows = document.getElementById('sidebarDoneRows');
    if (rows) rows.innerHTML = '<div class="sd-row"><span class="sd-name">言语理解</span><span class="sd-bar"><span class="sd-fill" style="width:60%"></span></span><span class="sd-num">120</span><span class="sd-rate hi">85.0%</span></div>' +
      '<div class="sd-row"><span class="sd-name">资料分析</span><span class="sd-bar"><span class="sd-fill" style="width:40%"></span></span><span class="sd-num">80</span><span class="sd-rate mid">72.5%</span></div>';
    const tot = document.getElementById('sidebarDoneTotal');
    if (tot) tot.textContent = '全部分区 · 已做 200 题';
  });
  await sleep(200);

  const r = await p.evaluate(() => {
    const sidebar = document.getElementById('sidebar');
    const contentArea = sidebar.children[1];
    const cards = [...contentArea.children].filter(el => el.classList.contains('sb-card') || ['sidebarTimerCard', 'sidebarReviewCard'].includes(el.id));
    const box = el => { const x = el.getBoundingClientRect(); return { w: +x.width.toFixed(1), h: +x.height.toFixed(1), x: +x.x.toFixed(1), y: +x.y.toFixed(1), right: +x.right.toFixed(1), bottom: +x.bottom.toFixed(1) }; };
    const cs = el => getComputedStyle(el);
    const cardInfo = cards.filter(c => cs(c).display !== 'none').map(c => {
      const s = cs(c);
      return { id: c.id, pad: [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].join(' '), mb: s.marginBottom, br: s.borderTopWidth, rad: s.borderTopLeftRadius, bg: s.backgroundColor };
    });
    // 内部不得再有「带边框/白底内边距」的嵌套卡片：标题、状态行、网格、列表、滑块行
    const innerSel = '#sidebar .sb-card-head, #sidebar .sb-card .module-title, #sidebar .pomodoro-title, #sidebar .sidebar-review-title, #sidebar #pomodoroStatus, #sidebar #sidebarStatus, #sidebar #sidebarDoneTotal, #sidebar #sidebarDoneRows, #sidebar .sb-volume-row, #sidebar .sound-grid, #sidebar .sidebar-tool-grid, #sidebar .exam-grid, #sidebar #customSoundList';
    const nested = [...document.querySelectorAll(innerSel)].filter(el => cs(el).display !== 'none').map(el => {
      const s = cs(el);
      return { tag: el.id || el.className || el.tagName, bt: s.borderTopWidth, bg: s.backgroundColor, pt: s.paddingTop, pl: s.paddingLeft };
    });
    const nestedBad = nested.filter(n => n.bt !== '0px' || (n.bg !== 'rgba(0, 0, 0, 0)' && n.bg !== 'transparent') || parseFloat(n.pt) !== 0 || parseFloat(n.pl) !== 0);

    // 卡片头同一行：标题与右侧元素
    const sameRow = (a, b) => !!a && !!b && Math.abs(box(a).y - box(b).y) <= 4;
    const headRows = {
      timer: sameRow(document.querySelector('#sidebarTimerCard .module-title'), document.getElementById('sidebarResetTimer')),
      done: sameRow(document.querySelector('#sidebarDoneCard .module-title'), document.getElementById('sidebarDoneTotal')),
      pomo: sameRow(document.querySelector('#pomodoroCard .pomodoro-title'), document.getElementById('pomodoroStatus')),
    };
    const headBoxes = [...document.querySelectorAll('#sidebar .sb-card-head')].map(el => ({ id: el.parentElement.id, h: box(el).h }));

    // 工具按钮：全部 36px 高、两列等宽、文案单行不溢出
    const toolBtns = [...document.querySelectorAll('#sidebar .sidebar-tool-btn')];
    const tools = toolBtns.map(btn => {
      const s = cs(btn);
      return {
        tool: btn.dataset.tool, h: +box(btn).h.toFixed(1), w: +box(btn).w.toFixed(1), y: +box(btn).y.toFixed(1),
        ws: s.whiteSpace, clipped: btn.scrollHeight > btn.clientHeight + 1 || btn.scrollWidth > btn.clientWidth + 1,
      };
    });
    const trainW = [...document.querySelectorAll('#sidebarTrainCard .sidebar-tool-btn')].map(x => +box(x).w.toFixed(1));
    const trainH = [...document.querySelectorAll('#sidebarTrainCard .sidebar-tool-btn')].map(x => +box(x).h.toFixed(1));
    const examH = [...document.querySelectorAll('#sidebarExamCard .sidebar-tool-btn')].map(x => +box(x).h.toFixed(1));

    // 背景音仍 38px，标题 + 副标题同一行
    const sndH = [...new Set([...document.querySelectorAll('#sidebar button[data-snd]')].map(x => +box(x).h.toFixed(1)))];
    const sndTitle = document.querySelector('#sidebarSoundCard .module-title');
    const sub = document.querySelector('#sidebarSoundCard .sb-sub');
    const subSameLine = !!sub && sndTitle && Math.abs(box(sub).y - box(sndTitle).y) <= 4 && box(sub).right <= box(sndTitle).right + 1;

    // 做题统计两行：正确率与题数同行不溢出
    const sdRows = [...document.querySelectorAll('#sidebarDoneRows .sd-row')].map(row => {
      const num = row.querySelector('.sd-num'), rate = row.querySelector('.sd-rate');
      const rb = row.getBoundingClientRect();
      return {
        h: +rb.height.toFixed(1), same: Math.abs(num.getBoundingClientRect().top - rate.getBoundingClientRect().top) <= 2,
        inRow: rate.getBoundingClientRect().right <= rb.right + 0.5, noX: row.scrollWidth <= row.clientWidth + 1,
      };
    });

    const caBox = box(contentArea);
    return {
      cardInfo, nestedBad, nestedCount: nested.length,
      headRows, headBoxes, tools, trainW, trainH, examH, sndH, subSameLine, sdRows,
      scrollH: contentArea.scrollHeight, clientH: contentArea.clientHeight,
      contentH: caBox.h, noHorizX: contentArea.scrollWidth <= contentArea.clientWidth + 1,
      timerH: +box(document.getElementById('sidebarTimerCard')).h.toFixed(1),
      pomoH: +box(document.getElementById('pomodoroCard')).h.toFixed(1),
      reviewH: +box(document.getElementById('sidebarReviewCard')).h.toFixed(1),
      allInside: cards.every(c => cs(c).display === 'none' || (box(c).x >= caBox.x - 1 && box(c).right <= caBox.x + caBox.w + 1)),
    };
  });

  const allPad = r.cardInfo.every(c => c.pad === '8px 10px 9px 10px');
  check('① 每块功能只有一层卡片：统一 8/10/9 内边距、10px 间距、8px 圆角、白底浅边',
    r.cardInfo.length >= 8 && allPad && r.cardInfo.every(c => c.mb === '10px' && c.br === '1px' && c.rad === '8px' && c.bg === 'rgb(255, 255, 255)'),
    JSON.stringify(r.cardInfo.map(c => [c.id || '?', c.pad, c.mb, c.rad])));
  check('② 内部标题/网格/状态/滑块行无第二层边框盒（共检查 ' + r.nestedCount + ' 个内部元素）', r.nestedBad.length === 0, JSON.stringify(r.nestedBad.slice(0, 4)));
  check('③ 卡片头标题与右侧状态/操作同一行（计时/RESET、做题/总数、番茄钟/状态）',
    r.headRows.timer && r.headRows.done && r.headRows.pomo && r.headBoxes.every(b => b.h <= 22),
    JSON.stringify({ headRows: r.headRows, headBoxes: r.headBoxes }));
  check('④ 专项训练/智能组卷按钮统一 36px 高、两列等宽、单行不溢出',
    r.tools.length === 11 && r.trainH.every(x => x === 36) && r.examH.every(x => x === 36) &&
    Math.max(...r.trainW) - Math.min(...r.trainW) <= 1 && r.tools.every(t => !t.clipped && t.ws === 'nowrap'),
    JSON.stringify({ trainH: r.trainH, trainW: r.trainW, examH: r.examH, bad: r.tools.filter(t => t.clipped) }));
  check('⑤ 背景音按钮仍统一 38px，标题 + 副标题同一行', r.sndH.length === 1 && r.sndH[0] === 38 && r.subSameLine, JSON.stringify({ sndH: r.sndH, subSameLine: r.subSameLine }));
  check('⑥ 做题统计行内正确率与题数同行、不溢出、行高 ≤ 16px',
    r.sdRows.length === 2 && r.sdRows.every(x => x.same && x.inRow && x.noX && x.h <= 16), JSON.stringify(r.sdRows));
  check('⑦ 整体高度收紧（滚动高度 < 1450px，旧版 ~1900px）且卡片不越界',
    r.scrollH < 1450 && r.noHorizX && r.allInside, 'scrollH=' + r.scrollH + ' timer=' + r.timerH + ' pomo=' + r.pomoH + ' review=' + r.reviewH);
  check('⑧ 全程无 JS 报错', errs.length === 0, errs.slice(0, 2).join(' | '));
  await b.close();
}

(async () => {
  await runCase('Chrome 390×844（手机侧栏）', 390, 844);
  await runCase('Chrome 320×700（窄屏）', 320, 700);
  console.log(fails === 0 ? '\n全部通过' : '\n失败 ' + fails + ' 项');
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
