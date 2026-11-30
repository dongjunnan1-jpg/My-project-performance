// 「✏️ 答案已改」徽标 + 「只显示改过答案」筛选 回归（2026-12-01）
// 场景：同名文件更新版导入，某题答案 A→C（走就地刷新路径）→
//   1) 题对象打 _ansUpd 标记并随文件持久化
//   2) 题目标题行出现「✏️ 答案已改」徽标，紧挨一键复制按钮
//   3) 「全部状态」下拉选「只显示改过答案」能筛出该题
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const APP = 'file://' + encodeURI(path.join(process.cwd(), 'index.html'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('✓ ' + name); }
  else { fail++; console.log('✗ ' + name + ' — ' + (detail || '')); }
}
function mkQ(i, answer) {
  return {
    id: 't' + i,
    content: '改答测试第' + i + '题：下列说法正确的是？唯一指纹 abc-' + i + '。',
    options: ['选项甲' + i, '选项乙' + i, '选项丙' + i, '选项丁' + i],
    answer: answer || 'A',
    analysis: '解析第' + i + '题'
  };
}
(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ansupd-'));
  const v1 = { questions: [mkQ(0, 'A'), mkQ(1, 'A'), mkQ(2, 'A')] };
  const v2 = { questions: [mkQ(0, 'C'), mkQ(1, 'A'), mkQ(2, 'A')] };  // 仅 q0 答案 A→C
  const fx = path.join(tmp, '改答测试_3题.json');
  fs.writeFileSync(fx, JSON.stringify(v1));

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [], dialogs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { dialogs.push(d.message()); await d.accept(); });
  await p.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(1500);
  await p.selectOption('#zoneSelect', 'gk');
  await p.setInputFiles('#fileInput', [fx]);
  await sleep(2500);
  const fid = await p.evaluate(() => index.gk[0].id);

  // ---- 更新版导入：q0 答案 A→C ----
  fs.writeFileSync(fx, JSON.stringify(v2));
  await p.setInputFiles('#fileInput', [fx]);
  await sleep(2500);
  let st = await p.evaluate(fid => ({
    ans: db.gk[fid].questions[0].answer,
    marked: db.gk[fid].questions[0]._ansUpd === 1,
    unmarked: !db.gk[fid].questions[1]._ansUpd && !db.gk[fid].questions[2]._ansUpd
  }), fid);
  check('q0 答案已刷新为 C', st.ans === 'C', 'answer=' + st.ans);
  check('q0 打了 _ansUpd 标记', st.marked);
  check('未改答案的 q1/q2 无标记', st.unmarked);

  // ---- 徽标渲染：在标题行里、紧挨一键复制按钮（徽标在复制按钮左侧） ----
  //  导入后的渲染走 ensureZoneView 异步链路，轮询等待徽标出现
  st = { hasBadge: false };
  for (let i = 0; i < 25 && !st.hasBadge; i++) {
    await sleep(200);
    st = await p.evaluate(() => {
      const title = document.querySelector('#content .question .q-title');
      if (!title) return { hasBadge: false };
      const badge = title.querySelector('.q-ansupd-badge');
      const copy = title.querySelector('.q-copy-btn');
      return {
        hasTitle: true,
        hasBadge: !!badge,
        badgeText: badge ? badge.textContent : '',
        adjacent: !!(badge && copy && badge.nextElementSibling === copy)
      };
    });
  }
  check('标题行出现「✏️ 答案已改」徽标', st.hasBadge, JSON.stringify(st));
  check('徽标紧挨一键复制按钮（在其左侧）', st.adjacent, JSON.stringify(st));

  // ---- 筛选：状态下拉选「只显示改过答案」 ----
  const optExists = await p.evaluate(() => {
    const sel = document.getElementById('statusFilter');
    return Array.from(sel.options).some(o => o.value === 'ansupd');
  });
  check('状态下拉含「只显示改过答案」选项', optExists);
  await p.selectOption('#statusFilter', 'ansupd');
  await sleep(1200);
  st = await p.evaluate(() => ({
    shown: Array.from(document.querySelectorAll('#content .question')).length,
    badges: document.querySelectorAll('#content .q-ansupd-badge').length,
    statsShown: !!(document.querySelector('.essay-filter-stats') || document.getElementById('pageMeta'))
  }));
  check('筛选后只显示 1 题（改过答案的 q0）', st.shown === 1, JSON.stringify(st));
  check('筛选结果带徽标', st.badges === 1, JSON.stringify(st));

  // ---- 持久化：刷新页面后标记仍在（随文件存储） ----
  await p.reload({ waitUntil: 'load', timeout: 120000 });
  await sleep(2500);
  st = await p.evaluate(fid => ({ marked: !!(db.gk[fid] && db.gk[fid].questions[0] && db.gk[fid].questions[0]._ansUpd) }), fid);
  check('刷新页面后 _ansUpd 标记仍在（已持久化）', st.marked, JSON.stringify(st));

  check('全程无 JS 报错', errs.length === 0, errs.join('|'));

  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
