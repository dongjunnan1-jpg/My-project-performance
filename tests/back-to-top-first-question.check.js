/**
 * 回归：右下角「↑」按钮落点 = 点「下一页」的落点 —— 2026-11-26
 *      2026-12-19 起：落点处筛选条若吸顶折叠（fixed 高 52/56px），到达后 body 加 .fb-away
 *      让折叠条隐藏，第一题卡片完整露出（用户图 2）；再滚动 >10px 折叠条恢复显示。
 *
 * 断言：
 *   A. 原行为确实不同：页面顶端(0) ≠ 第一题落点，且第一题落点在下方；
 *   B. 点「↑」后 scrollY ≈ 第一题落点（误差 ≤ 4px）；第一题完整露出（视口 top ≈ 12px，
 *      折叠条 .fb-away 隐藏：opacity 0、pointer-events none，不遮题卡头部）；
 *   B2. 再滚动 40px：.fb-away 移除，折叠条恢复可见（opacity 1）；
 *   C. 点「下一页」后 scrollY 与「↑」落点一致（差 ≤ 4px），同样让位；
 *   D. 无可见题目（筛选到 0 题）时点「↑」退回 0，且不报错；
 *   E. 全程无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/back-to-top-first-question.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/2800题_官方分类版/2800题_合并.json';
const TMP = path.join(os.tmpdir(), 'back-to-top-test');

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

function buildFixture() {
  if (!fs.existsSync(SRC)) return null;
  const src = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const out = src.questions.slice(0, 45).map((q, i) => {
    const c = JSON.parse(JSON.stringify(q));
    c.source = '2024年国家公务员录用考试《行测》（副省）第' + (i + 1) + '题';
    return c;
  });
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, '行测_置顶测试45题.json');
  fs.writeFileSync(file, JSON.stringify({ name: '行测_置顶测试45题', questionCount: out.length, questions: out }));
  return file;
}

// 等平滑滚动停下：连续两次取到的 scrollY 相同
async function settle(p) {
  let last = -1, same = 0;
  for (let i = 0; i < 60; i++) {
    await sleep(80);
    const y = await p.evaluate(() => Math.round(window.scrollY));
    if (y === last) { if (++same >= 3) return y; } else { same = 0; last = y; }
  }
  return last;
}

const targetOfFirstQuestion = p => p.evaluate(() => {
  const first = document.querySelector('#content .question.visible');
  if (!first) return null;
  return Math.round(Math.max(0, first.getBoundingClientRect().top + window.pageYOffset - 12));
});

(async () => {
  const fixture = buildFixture();
  if (!fixture) { console.error('源题库不存在：' + SRC); process.exit(2); }

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { await d.dismiss(); });

  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.setInputFiles('#fileInput', [fixture]);
  for (let i = 0; i < 60; i++) {
    await sleep(400);
    if (await p.evaluate(() => getZoneQuestions('gk', '__all__').length) >= 40) break;
  }
  await p.evaluate(() => switchZone('gk'));
  await sleep(1200);

  // 预期落点：第 1 页第一题上方 12px
  await p.evaluate(() => window.scrollTo(0, 0));
  await sleep(200);
  const expectTop = await targetOfFirstQuestion(p);
  console.log('  第一题落点:', expectTop);
  check('A1 能取到第一题落点', typeof expectTop === 'number' && expectTop > 0);

  // 滑到很下面，按钮应出现
  await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const yBottom = await settle(p);
  const visible = await p.evaluate(() => {
    const b = document.getElementById('backToTop');
    return !!b && b.classList.contains('visible') && getComputedStyle(b).display !== 'none';
  });
  check('A2 滑到底后「↑」按钮可见', visible === true, 'scrollY=' + yBottom);
  check('A3 底部位置与第一题落点不同', yBottom > expectTop + 100, yBottom + ' vs ' + expectTop);
  /* 吸顶折叠（fb-docked）时文档布局与未吸顶相差数 px（筛选条 fixed + spacer 补位），
     落点以「停稳在底部、已吸顶」时现量的第一题位置为准 */
  await sleep(300);
  const expectTopDock = await targetOfFirstQuestion(p);
  console.log('  吸顶态第一题落点:', expectTopDock, '（未吸顶端:', expectTop, '）');

  // —— B. 点「↑」 ——
  await p.evaluate(() => document.getElementById('backToTop').click());
  const yUp = await settle(p);
  await sleep(350);
  const upState = await p.evaluate(() => {
    const f = document.querySelector('#content .question.visible');
    const bar = document.getElementById('filterBar');
    const cs = getComputedStyle(bar);
    return { top: Math.round(f.getBoundingClientRect().top),
      away: document.body.classList.contains('fb-away'),
      opacity: cs.opacity, pe: cs.pointerEvents };
  });
  check('B1 点「↑」后落在第一题位置', Math.abs(yUp - expectTopDock) <= 4, yUp + ' vs ' + expectTopDock);
  check('B2 不再滚到页面最顶端', yUp !== 0, yUp);
  check('B2a 第一题完整露出：视口 top ≈ 12px（0~18 之间）', upState.top >= 0 && upState.top <= 18, JSON.stringify(upState));
  check('B2b 落点处折叠条让位：.fb-away 在、opacity 0、不可点（不遮题卡头部）',
    upState.away && upState.opacity === '0' && upState.pe === 'none', JSON.stringify(upState));

  // B3. 再滚动 40px：让位解除、折叠条恢复
  await p.evaluate(() => window.scrollBy(0, 40));
  await sleep(450);
  const scrolled = await p.evaluate(() => {
    const bar = document.getElementById('filterBar');
    const cs = getComputedStyle(bar);
    return { away: document.body.classList.contains('fb-away'), opacity: cs.opacity, pe: cs.pointerEvents,
      docked: document.body.classList.contains('fb-docked') };
  });
  check('B3 再滚动 40px 后 .fb-away 移除、折叠条恢复显示', !scrolled.away && scrolled.opacity === '1' && scrolled.pe === 'auto' && scrolled.docked, JSON.stringify(scrolled));

  // —— C. 点「下一页」的落点 ——
  await p.evaluate(() => goPage(2));
  await sleep(800);
  const yNext = await settle(p);
  await sleep(300);
  const nextState = await p.evaluate(() => {
    const f = document.querySelector('#content .question.visible');
    return { top: Math.round(f.getBoundingClientRect().top), away: document.body.classList.contains('fb-away') };
  });
  check('C1 「下一页」落点与「↑」落点一致', Math.abs(yNext - yUp) <= 4, yNext + ' vs ' + yUp);
  check('C1b 「下一页」后第一题同样完整露出（top ≈ 12px、.fb-away 在）',
    nextState.top >= 0 && nextState.top <= 18 && nextState.away, JSON.stringify(nextState));

  // 再回第 1 页复验一次（DOM 重排后仍成立）
  await p.evaluate(() => goPage(1));
  await sleep(800);
  await settle(p);
  await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await settle(p);
  await p.evaluate(() => document.getElementById('backToTop').click());
  const yUp2 = await settle(p);
  await sleep(300);
  check('B4 回到第 1 页后再点「↑」仍落在第一题', Math.abs(yUp2 - expectTopDock) <= 4, yUp2 + ' vs ' + expectTopDock);

  // —— D. 无可见题目时退回顶部 ——
  // 用「只显示错题」把列表清空（该 fixture 一道错题都没做过）
  await p.evaluate(() => {
    window.scrollTo(0, document.body.scrollHeight);
    const s = document.getElementById('statusFilter');
    s.value = 'wrong';
    s.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await sleep(1200);
  const hasQ = await p.evaluate(() => !!document.querySelector('#content .question.visible'));
  check('D0 筛选后列表已清空', hasQ === false);
  if (!hasQ) {
    await p.evaluate(() => document.getElementById('backToTop').click());
    const yEmpty = await settle(p);
    check('D1 无题目时「↑」退回页面顶部', yEmpty === 0, yEmpty);
  }

  check('E1 无 JS 报错', errs.length === 0, errs.join(' | '));

  console.log('\n' + (fails === 0 ? '✅ 全部通过' : '❌ 失败 ' + fails + ' 项'));
  await b.close();
  process.exit(fails === 0 ? 0 : 1);
})();
