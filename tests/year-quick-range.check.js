/**
 * 回归：年份面板新增「3年 / 5年 / 10年」快捷区间 —— 2026-11-26
 *
 * 用户诉求：「在年份选择面板内再加 3年真题 / 5年真题 / 10年真题，点一下自动选年份，
 *            比一个个点快；但和手动单选年份要联动」。
 * 定稿口径：方案 B（与「全选」「清空」挤在同一行，五个按钮等分）；
 *           「N年」= 按自然年，从候选项里最大的年份往下数 N 年。
 *
 * 断言：
 *   ① 年份面板头部有 全选 / 清空 / 3年 / 5年 / 10年 五个按钮，且在同一行（y 坐标一致）；
 *   ② 地区 / 模块 面板**没有**快捷按钮（只在年份面板追加）；
 *   ③ 点「3年」→ 选中最上面 3 个年份，题目数 = 这三年之和，摘要写「已选3年」；
 *   ④ 点「5年」「10年」→ 逐年递增；10年 在本题库里只有 7 个年份 → 全选效果；
 *   ⑤ 联动：手动取消其中一年 → 三个快捷按钮全部熄灭；
 *           手动把那一年的勾加回来 → 「3年」自动重新点亮；
 *   ⑥ 同一时刻最多只有一个快捷按钮高亮（年份不足时 5年 与 10年 会算出同一组年份）；
 *   ⑦ 「全选」「清空」行为不变；
 *   ⑧ 全程无 JS 运行时报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/year-quick-range.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/2800题_官方分类版/2800题_合并.json';
const TMP = path.join(os.tmpdir(), 'year-quick-test');

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* 7 个年份 × 10 题 = 70：2024 2023 2022 2021 2020 2019 2018
   这样 3年 = 30、5年 = 50、10年 只能取到 7 个年份 = 70（用于验证「10年 与 5年 不同组」） */
const YEARS = [2024, 2023, 2022, 2021, 2020, 2019, 2018];
const PROV = ['国考', '广东', '江苏', '山东', '浙江', '北京', '上海'];

function buildFixture() {
  if (!fs.existsSync(SRC)) return null;
  const src = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const by = {};
  src.questions.forEach(q => { (by[q.bigCategory] = by[q.bigCategory] || []).push(q); });
  const pool = [];
  ['判断推理', '常识判断', '言语理解与表达', '数量关系'].forEach(mod => {
    (by[mod] || []).forEach(q => { if (pool.length < 70) pool.push(q); });
  });
  if (pool.length < 70) return null;

  const out = [];
  let idx = 0;
  YEARS.forEach((y, gi) => {
    for (let k = 1; k <= 10; k++) {
      const c = JSON.parse(JSON.stringify(pool[idx++]));
      c.source = y + '年' + (PROV[gi] === '国考' ? '国家公务员录用考试' : PROV[gi] + '省公务员录用考试')
        + '《行测》第' + k + '题';
      c.questionMeta = Object.assign({}, c.questionMeta, { correctRatio: 70 });
      out.push(c);
    }
  });
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, '行测_年份快捷区间测试70题.json');
  fs.writeFileSync(file, JSON.stringify({ name: '行测_年份快捷区间测试70题', questionCount: out.length, questions: out }));
  return file;
}

const state = p => p.evaluate(() => ({
  year: filterState.year,
  n: getFiltered().length,
  summary: document.getElementById('yearFilter').options[0].textContent.trim()
}));

async function openPanel(p, selId) {
  await p.evaluate(id => {
    const el = document.getElementById(id);
    el.scrollIntoView({ block: 'center' });
  }, selId);
  await sleep(250);
  const box = await p.evaluate(id => {
    const r = document.getElementById(id).getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  }, selId);
  await p.mouse.click(box.x, box.y);
  await sleep(450);
}

const quickInfo = p => p.evaluate(() => {
  const pn = document.querySelector('.qf-panel.open');
  if (!pn) return null;
  const bs = [...pn.querySelectorAll('.qf-head button')];
  return {
    labels: bs.map(b => b.textContent.trim()),
    y: bs.map(b => Math.round(b.getBoundingClientRect().top)),
    quick: [...pn.querySelectorAll('.qf-quick')].map(b => ({
      n: Number(b.getAttribute('data-n')),
      on: b.classList.contains('on'),
      w: Math.round(b.getBoundingClientRect().width),
      overflow: b.scrollWidth > b.clientWidth + 1
    })),
    headHasAll: !!pn.querySelector('[data-act="all"]'),
    headHasNone: !!pn.querySelector('[data-act="none"]')
  };
});

const clickQuick = (p, n) => p.evaluate(n => {
  const pn = document.querySelector('.qf-panel.open');
  const b = pn && pn.querySelector('.qf-quick[data-n="' + n + '"]');
  if (!b) return false;
  b.click();
  return true;
}, n);

const clickAct = (p, a) => p.evaluate(a => {
  const pn = document.querySelector('.qf-panel.open');
  const b = pn && pn.querySelector('[data-act="' + a + '"]');
  if (!b) return false;
  b.click();
  return true;
}, a);

const toggleYear = (p, v) => p.evaluate(v => {
  const pn = document.querySelector('.qf-panel.open');
  const o = pn && [...pn.querySelectorAll('.qf-opt')].find(x => x.getAttribute('data-v') === v);
  if (!o) return false;
  o.click();
  return true;
}, v);

const onChips = p => p.evaluate(() => {
  const pn = document.querySelector('.qf-panel.open');
  return pn ? [...pn.querySelectorAll('.qf-quick.on')].map(b => Number(b.getAttribute('data-n'))) : [];
});

(async () => {
  const fixture = buildFixture();
  if (!fixture) { console.error('源题库不存在或题目不足 70 道：' + SRC); process.exit(2); }

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));

  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.setInputFiles('#fileInput', [fixture]);
  for (let i = 0; i < 60; i++) {
    await sleep(400);
    const n = await p.evaluate(() => getZoneQuestions('gk', '__all__').length);
    if (n >= 70) break;
  }
  await p.evaluate(() => switchZone('gk'));
  await sleep(1000);

  const s0 = await state(p);
  console.log('  初始:', JSON.stringify(s0));
  check('① 初始 70 题、年份未筛', s0.n === 70 && s0.year === 'all', JSON.stringify(s0));

  // ① 年份面板结构
  await openPanel(p, 'yearFilter');
  const info = await quickInfo(p);
  console.log('  年份面板头部:', JSON.stringify(info && info.labels));
  check('① 头部五个按钮 = 全选/清空/3年/5年/10年',
    !!info && info.labels.join('|') === '全选|清空|3年|5年|10年', info && info.labels.join('|'));
  check('① 五个按钮在同一行（top 相同）',
    !!info && new Set(info.y).size === 1, info && info.y.join(','));
  check('① 三个快捷按钮初始都不高亮', !!info && info.quick.every(q => !q.on));
  check('① 快捷按钮文字没有溢出（不截断）',
    !!info && info.quick.every(q => !q.overflow), JSON.stringify(info && info.quick.map(q => q.w)));
  check('① 初始没有就地提示条', await p.evaluate(() => !document.querySelector('.qf-panel.open .qf-note')));

  // ② 只在年份面板追加
  await p.keyboard.press('Escape');
  await sleep(300);
  await openPanel(p, 'provinceFilter');
  const provInfo = await quickInfo(p);
  check('② 地区面板没有快捷按钮', !!provInfo && provInfo.quick.length === 0,
    provInfo && JSON.stringify(provInfo.labels));
  await p.keyboard.press('Escape');
  await sleep(300);

  // ③ 点 3年
  await openPanel(p, 'yearFilter');
  check('③ 点得到「3年」按钮', await clickQuick(p, 3));
  await sleep(700);
  const s3 = await state(p);
  console.log('  3年:', JSON.stringify(s3));
  check('③ 3年 → 2024,2023,2022 = 30 题',
    s3.year === '2024,2023,2022' && s3.n === 30, JSON.stringify(s3));
  check('③ 摘要 = 已选3年', s3.summary === '已选3年', s3.summary);
  check('③ 面板保持打开', await p.evaluate(() => !!document.querySelector('.qf-panel.open')));
  check('③ 只有「3年」高亮', JSON.stringify(await onChips(p)) === '[3]', JSON.stringify(await onChips(p)));

  // ④ 5年 / 10年
  await clickQuick(p, 5);
  await sleep(700);
  const s5 = await state(p);
  console.log('  5年:', JSON.stringify(s5));
  check('④ 5年 → 2024..2020 = 50 题',
    s5.year === '2024,2023,2022,2021,2020' && s5.n === 50, JSON.stringify(s5));
  check('④ 只有「5年」高亮', JSON.stringify(await onChips(p)) === '[5]', JSON.stringify(await onChips(p)));

  await clickQuick(p, 10);
  await sleep(700);
  const s10 = await state(p);
  console.log('  10年:', JSON.stringify(s10));
  check('④ 10年 → 本题库只有 7 个年份，全选 = 70 题',
    s10.n === 70 && s10.year.split(',').length === 7, JSON.stringify(s10));
  check('④ 只有「10年」高亮（5年 与 10年 同组时不双亮）',
    JSON.stringify(await onChips(p)) === '[10]', JSON.stringify(await onChips(p)));

  // ⑤ 联动：手动取消一年
  await clickQuick(p, 3);
  await sleep(600);
  check('⑤ 回到 3年 状态', (await state(p)).year === '2024,2023,2022');
  check('⑤ 手动取消 2023', await toggleYear(p, '2023'));
  await sleep(700);
  const sM = await state(p);
  console.log('  手动去掉 2023:', JSON.stringify(sM));
  check('⑤ 年份变成 2024,2022 = 20 题', sM.n === 20, JSON.stringify(sM));
  check('⑤ 手动增减后三个快捷按钮全部熄灭',
    JSON.stringify(await onChips(p)) === '[]', JSON.stringify(await onChips(p)));

  check('⑤ 手动把 2023 加回来', await toggleYear(p, '2023'));
  await sleep(700);
  check('⑤ 集合刚好回到 3年 → 「3年」自动点亮',
    JSON.stringify(await onChips(p)) === '[3]', JSON.stringify(await onChips(p)));

  // ⑦ 全选 / 清空
  await clickAct(p, 'all');
  await sleep(700);
  const sAll = await state(p);
  check('⑦ 全选 = 70 题', sAll.n === 70, JSON.stringify(sAll));
  /* 本题库只有 7 个年份，「全选」得到的集合与「10年」完全相同，点亮属于正确联动；
     要守的是「同一时刻最多一个高亮」，不是「全选时必须全灭」。 */
  const allChips = await onChips(p);
  check('⑦ 全选时最多只有一个快捷按钮高亮', allChips.length <= 1, JSON.stringify(allChips));
  await clickAct(p, 'none');
  await sleep(700);
  const sNone = await state(p);
  check('⑦ 清空 = 全部年份、70 题', sNone.year === 'all' && sNone.n === 70, JSON.stringify(sNone));

  check('⑧ 全程无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '));

  await b.close();
  console.log(fails ? `\n❌ ${fails} 项未通过` : '\n✅ 全部通过');
  process.exit(fails ? 1 : 0);
})();
