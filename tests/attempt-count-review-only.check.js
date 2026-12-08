/**
 * 回归：「做过 N 次」只在复盘模式显示，且贴在 📋 复制按钮右侧 —— 2026-12-09c
 *
 * 用户诉求（2026-12-09）：
 *   原先「做过几次」是隐藏功能（SHOW_ATTEMPT_COUNT=false）；
 *   现在点「今日复盘」进入复盘后，要在那个 📋 复制按钮旁边把它显示出来；
 *   正常刷题（不在复盘里）仍然保持隐藏。
 *
 * 断言：
 *   ① 正常刷题页：题头没有 .q-attempt-count（计数照旧写 localStorage）；
 *   ② 正常刷题页：📋 复制按钮照旧存在（不能被本次改动弄坏）；
 *   ③ 进入复盘：每张题卡都有一个 .q-attempt-count，且可见；
 *   ④ 复盘里：徽标紧跟在 📋 复制按钮后面（previousElementSibling 是 .q-copy-btn）；
 *   ⑤ 复盘里：文案 = 「做过N次」，N 取自 localStorage 真实计数；
 *   ⑥ 桌面宽屏下徽标与复制按钮同一行（视觉上「在旁边」）；
 *   ⑦ 退出复盘：徽标全部消失，复制按钮仍在；
 *   ⑧ 再次进入复盘：计数变化能刷新（幂等重渲染不粘旧值）；
 *   ⑨ 390px 窄屏：徽标仍可见、不超出一行宽度、无横向溢出；
 *   ⑩ 全程无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/attempt-count-review-only.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/2800题_官方分类版/2800题_合并.json';
const TMP = path.join(os.tmpdir(), 'attempt-count-review-test');

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

function buildFixture() {
  if (!fs.existsSync(SRC)) return null;
  const src = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const by = {};
  src.questions.forEach(q => { (by[q.bigCategory] = by[q.bigCategory] || []).push(q); });
  const pool = [];
  ['判断推理', '常识判断', '言语理解与表达'].forEach(mod => {
    (by[mod] || []).forEach(q => { if (pool.length < 30) pool.push(q); });
  });
  if (pool.length < 12) return null;
  const out = pool.map((q, i) => {
    const c = JSON.parse(JSON.stringify(q));
    c.source = '2024年国家公务员录用考试《行测》（副省）第' + (i + 1) + '题';
    c.questionMeta = Object.assign({}, c.questionMeta, { correctRatio: 70 });
    return c;
  });
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, '行测_做题次数复盘测试30题.json');
  fs.writeFileSync(file, JSON.stringify({ name: '行测_做题次数复盘测试30题', questionCount: out.length, questions: out }));
  return file;
}

/* 读页面上每张题卡的：key、是否有次数徽标、文案、是否紧跟复制按钮 */
const badgeState = p => p.evaluate(() => {
  return [...document.querySelectorAll('#content .question')].map(card => {
    const title = card.querySelector('.q-title');
    const badge = title ? title.querySelector('.q-attempt-count') : null;
    const copy = title ? title.querySelector('.q-copy-btn') : null;
    return {
      key: card.id.replace(/^q-/, ''),
      hasBadge: !!badge,
      text: badge ? badge.textContent.trim() : null,
      visible: badge ? (badge.getBoundingClientRect().width > 0) : false,
      afterCopy: !!(badge && copy && badge.previousElementSibling === copy),
      hasCopy: !!copy,
      badgeTop: badge ? Math.round(badge.getBoundingClientRect().top) : null,
      copyTop: copy ? Math.round(copy.getBoundingClientRect().top) : null,
      badgeRight: badge ? Math.round(badge.getBoundingClientRect().right) : null,
      badgeLeft: badge ? Math.round(badge.getBoundingClientRect().left) : null,
      copyRight: copy ? Math.round(copy.getBoundingClientRect().right) : null
    };
  });
});

(async () => {
  const fixture = buildFixture();
  if (!fixture) { console.error('源题库不存在或题目不足：' + SRC); process.exit(2); }

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 1024, height: 900 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { await d.dismiss(); });

  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.setInputFiles('#fileInput', [fixture]);
  for (let i = 0; i < 60; i++) {
    await sleep(400);
    if (await p.evaluate(() => getZoneQuestions('gk', '__all__').length) >= 12) break;
  }
  await p.evaluate(() => switchZone('gk'));
  await sleep(1200);

  // 正常做 2 道题（走真实作答路径 ⇒ 计数 +1）
  const answered = await p.evaluate(() => {
    const cards = [...document.querySelectorAll('#content .question')].slice(0, 2);
    const keys = [];
    cards.forEach(card => {
      const opt = card.querySelector('.q-options .option');
      if (opt) { opt.click(); keys.push(card.id.replace(/^q-/, '')); }
    });
    return keys;
  });
  await sleep(700);
  const counts = await p.evaluate(keys => {
    const all = JSON.parse(localStorage.getItem('qz_question_attempts_v1') || '{}');
    const out = {};
    keys.forEach(k => { out[k] = all[k] || 0; });
    return out;
  }, answered);
  console.log('  已作答 key:', JSON.stringify(answered), '→ 计数', JSON.stringify(counts));
  check('① 正常作答 2 题、每题计数 = 1', answered.length === 2 && Object.values(counts).every(n => n === 1), JSON.stringify(counts));

  // ① 正常模式：无次数徽标
  await p.evaluate(() => window.scrollTo(0, 0));
  await sleep(300);
  let st = await badgeState(p);
  check('① 正常刷题页无 .q-attempt-count', st.every(x => !x.hasBadge), JSON.stringify(st.map(x => x.hasBadge)));
  // ② 正常模式：复制按钮照旧
  check('② 正常刷题页仍有一键复制按钮', st.length > 0 && st.every(x => x.hasCopy), st.length + ' 张卡');

  // 把第一题的计数改成 3，验证文案取的是真实计数而不是写死 1
  await p.evaluate(k => {
    const all = JSON.parse(localStorage.getItem('qz_question_attempts_v1') || '{}');
    all[k] = 3;
    localStorage.setItem('qz_question_attempts_v1', JSON.stringify(all));
  }, answered[0]);

  // 进入复盘（真实点按钮）
  await p.evaluate(() => document.getElementById('reviewEntryBtn').scrollIntoView({ block: 'center' }));
  await sleep(200);
  const c = await p.evaluate(() => {
    const r = document.getElementById('reviewEntryBtn').getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  });
  await p.mouse.click(c.x, c.y);
  await sleep(900);

  const reviewing = await p.evaluate(() => (typeof reviewMode !== 'undefined') && !!reviewMode);
  check('③ 已进入复盘模式', reviewing === true);

  st = await badgeState(p);
  const poolSize = await p.evaluate(() => reviewSession ? reviewSession.keys.length : -1);
  console.log('  复盘池:', poolSize, '页内题卡:', st.length);
  check('③ 复盘里每张卡都有次数徽标', st.length > 0 && st.every(x => x.hasBadge), JSON.stringify(st.map(x => x.hasBadge)));
  check('③ 徽标可见（宽度 > 0）', st.every(x => x.visible), JSON.stringify(st.map(x => x.visible)));
  check('④ 徽标紧跟在 📋 复制按钮之后', st.every(x => x.afterCopy), JSON.stringify(st.map(x => x.afterCopy)));
  const textOf = {};
  st.forEach(x => { textOf[x.key] = x.text; });
  check('⑤ 文案 = 做过N次（N 取 localStorage 真实值）',
    textOf[answered[0]] === '做过3次' && textOf[answered[1]] === '做过1次',
    JSON.stringify(textOf));
  // ⑥ 桌面宽屏：徽标与复制按钮同一行，且靠右紧邻（间隙 0~20px）
  const sameRow = st.every(x => Math.abs(x.badgeTop - x.copyTop) <= 4);
  const gapOk = st.every(x => (x.badgeLeft - x.copyRight) >= 0 && (x.badgeLeft - x.copyRight) <= 20);
  check('⑥ 宽屏下徽标与复制按钮同一行', sameRow, JSON.stringify(st.map(x => [x.copyTop, x.badgeTop])));
  check('⑥ 徽标在复制按钮右侧（间隙 0~20px）', gapOk, JSON.stringify(st.map(x => x.badgeLeft - x.copyRight)));

  await p.locator('#content .question').first().screenshot({ path: path.join(__dirname, '..', 'docs', '20261209-复盘题头做题次数.png') });

  // ⑦ 退出复盘
  await p.evaluate(() => document.getElementById('reviewEntryBtn').scrollIntoView({ block: 'center' }));
  await sleep(200);
  const c2 = await p.evaluate(() => {
    const r = document.getElementById('reviewEntryBtn').getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  });
  await p.mouse.click(c2.x, c2.y);
  await sleep(1000);
  st = await badgeState(p);
  check('⑦ 退出复盘后徽标全部消失', st.length > 0 && st.every(x => !x.hasBadge), JSON.stringify(st.map(x => x.hasBadge)));
  check('⑦ 退出复盘后复制按钮仍在', st.every(x => x.hasCopy));

  // ⑧ 再次进入复盘：把第二题改到 7 次，文案要刷新
  await p.evaluate(k => {
    const all = JSON.parse(localStorage.getItem('qz_question_attempts_v1') || '{}');
    all[k] = 7;
    localStorage.setItem('qz_question_attempts_v1', JSON.stringify(all));
  }, answered[1]);
  await p.evaluate(() => document.getElementById('reviewEntryBtn').scrollIntoView({ block: 'center' }));
  await sleep(200);
  const c3 = await p.evaluate(() => {
    const r = document.getElementById('reviewEntryBtn').getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  });
  await p.mouse.click(c3.x, c3.y);
  await sleep(900);
  st = await badgeState(p);
  const t2 = {};
  st.forEach(x => { t2[x.key] = x.text; });
  check('⑧ 二次进入复盘计数能刷新（7 次）', t2[answered[1]] === '做过7次', JSON.stringify(t2));

  // ⑨ 390px 窄屏：徽标仍可见，且不撑出横向滚动
  await p.setViewportSize({ width: 390, height: 844 });
  await sleep(700);
  st = await badgeState(p);
  check('⑨ 390px 下徽标仍可见', st.length > 0 && st.every(x => x.visible), JSON.stringify(st.map(x => x.visible)));
  const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check('⑨ 390px 下无横向溢出', overflow <= 1, overflow);
  await p.locator('#content .question').first().screenshot({ path: path.join(__dirname, '..', 'docs', '20261209-复盘题头做题次数-390.png') });

  check('⑩ 全程无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '));

  await b.close();
  console.log(fails === 0 ? '\n全部通过' : '\n失败 ' + fails + ' 项');
  process.exit(fails === 0 ? 0 : 1);
})();
