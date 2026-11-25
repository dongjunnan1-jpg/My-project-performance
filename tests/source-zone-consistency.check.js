/**
 * 回归：其它分区（国省考 / 事业单位 / 公基）的来源是否也被「吞卷别」—— 2026-11-26
 *
 * 背景：模考分区曾把来源里第一个括号整段删掉，
 *   「2027年国考第四十三季行测模考大赛（地市级）第106题」
 *   → 「2027年国考第四十三季行测模考大赛」，副省级/地市级/各省卷全被合并。
 * 用户追问：其它分区也这样吗？
 *
 * 本测试回答两件事：
 *   A. 卷别是否保留 —— gk（副省级/地市级/行政执法类/B类）、
 *      sy（A类/综合岗/教育类）、gj（网友回忆版/精选/教育类）都必须各自成条，不许合并。
 *   B. 省份联动是否可用 —— 原来「江苏/深圳/新疆」只认「（江苏」这种括号紧跟省名的写法，
 *      而真题/事业单位/公基的卷名是把省名写在正文里（「2009年江苏省…（B类）」），
 *      选「江苏」后来源面板一条都不剩（gk 55 条、sy 58 条、gj 113 条全被滤掉）。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/source-zone-consistency.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/2800题_官方分类版/2800题_合并.json';
const TMP = path.join(os.tmpdir(), 'source-zone-consistency-test');

/* 文件名决定导入分区（detectZone）：行测→gk、事业单位→sy、公基→gj */
const CASES = [
  {
    zone: 'gk', file: '行测_国省考卷别测试.json', label: '国省考',
    sources: [
      '2024年国家公务员录用考试《行测》题（副省级网友回忆版）第1题',
      '2024年国家公务员录用考试《行测》题（地市级网友回忆版）第2题',
      '2024年国家公务员录用考试《行测》题（行政执法类）第3题',
      '2009年江苏省公务员录用考试《行测》题（B类）第4题',
      '2009年江苏省公务员录用考试《行测》题（A类）第5题',
      '2013年413联考《行测》题（辽宁/湖南/湖北/安徽）第6题'
    ],
    expect: [
      '2024年国家公务员录用考试《行测》题（副省级网友回忆版）',
      '2024年国家公务员录用考试《行测》题（地市级网友回忆版）',
      '2024年国家公务员录用考试《行测》题（行政执法类）',
      '2009年江苏省公务员录用考试《行测》题（B类）',
      '2009年江苏省公务员录用考试《行测》题（A类）',
      '2013年413联考《行测》题（辽宁/湖南/湖北/安徽）'
    ]
  },
  {
    zone: 'sy', file: '事业单位_卷别测试.json', label: '事业单位',
    sources: [
      '2019年河北省事业单位招聘考试《职业能力测验》（A类）第1题',
      '2019年河北省事业单位招聘考试《职业能力测验》（B类）第2题',
      '2018年10月山西省临汾市市直事业单位笔试精选题（综合岗）（网友回忆版）第3题',
      '2016年湖北省荆州市事业单位招录考试《综合应用能力测试》（教育类）第4题'
    ],
    expect: [
      '2019年河北省事业单位招聘考试《职业能力测验》（A类）',
      '2019年河北省事业单位招聘考试《职业能力测验》（B类）',
      '2018年10月山西省临汾市市直事业单位笔试精选题（综合岗）（网友回忆版）',
      '2016年湖北省荆州市事业单位招录考试《综合应用能力测试》（教育类）'
    ]
  },
  {
    zone: 'gj', file: '公基_卷别测试.json', label: '公基',
    sources: [
      '2019年12月内蒙古赤峰市事业单位招聘《公共基础知识和基本能力》试题（网友回忆版）第1题',
      '2019年12月内蒙古赤峰市事业单位招聘《公共基础知识和基本能力》试题（精选）第2题',
      '2022年河北省石家庄市市直事业单位公开招聘考试《公共基础知识》试题（教育类）第3题'
    ],
    expect: [
      '2019年12月内蒙古赤峰市事业单位招聘《公共基础知识和基本能力》试题（网友回忆版）',
      '2019年12月内蒙古赤峰市事业单位招聘《公共基础知识和基本能力》试题（精选）',
      '2022年河北省石家庄市市直事业单位公开招聘考试《公共基础知识》试题（教育类）'
    ]
  }
];

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

function buildFixture(testCase) {
  if (!fs.existsSync(SRC)) return null;
  const src = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const pool = src.questions.slice(0, testCase.sources.length);
  if (pool.length < testCase.sources.length) return null;
  const out = pool.map((q, i) => {
    const c = JSON.parse(JSON.stringify(q));
    c.source = testCase.sources[i];
    return c;
  });
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, testCase.file);
  fs.writeFileSync(file, JSON.stringify({ name: testCase.file.replace(/\.json$/, ''), questionCount: out.length, questions: out }));
  return file;
}

async function importInto(p, testCase, file) {
  await p.evaluate(z => switchZone(z), testCase.zone);
  await sleep(600);
  await p.setInputFiles('#fileInput', [file]);
  for (let i = 0; i < 40; i++) {
    await sleep(400);
    const n = await p.evaluate(z => getZoneQuestions(z, '__all__').length, testCase.zone);
    if (n >= testCase.sources.length) break;
  }
  await p.evaluate(z => switchZone(z), testCase.zone);
  await sleep(1000);
}

(async () => {
  if (!fs.existsSync(SRC)) { console.error('源题库不存在：' + SRC); process.exit(2); }

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));

  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);

  /* ---------- A. 三个分区的卷别是否各自成条 ---------- */
  const perZone = {};
  for (const tc of CASES) {
    const file = buildFixture(tc);
    if (!file) { console.error('造数据失败'); process.exit(2); }
    await importInto(p, tc, file);

    const st = await p.evaluate(() => ({
      zone: activeZone,
      values: (window.sourceValues || []).slice(),
      counts: Object.assign({}, window._sourceCount || {})
    }));
    perZone[tc.zone] = st;
    console.log('\n【' + tc.label + '】来源：' + JSON.stringify(st.values, null, 0));

    check(tc.label + ' 来源条数 = ' + tc.expect.length + '（卷别未被合并）',
      st.values.length === tc.expect.length, st.values.length);
    check(tc.label + ' 每条期望来源都存在且逐字相同',
      tc.expect.every(e => st.values.includes(e)),
      JSON.stringify(tc.expect.filter(e => !st.values.includes(e))));
    check(tc.label + ' 每条来源都保留括号（卷别/岗别）',
      st.values.every(v => /[（(][^）)]+[）)]/.test(v)),
      JSON.stringify(st.values.filter(v => !/[（(][^）)]+[）)]/.test(v))));
    check(tc.label + ' 没有只剩正文的合并项',
      !st.values.some(v => tc.expect.some(e => e !== v && e.indexOf(v) === 0)),
      '');
    check(tc.label + ' 面板计数与来源列表口径一致',
      st.values.every(v => st.counts[v] === 1) && Object.keys(st.counts).length === tc.expect.length,
      Object.keys(st.counts).length);
  }

  /* ---------- B. 省份联动：真题/事业单位/公基 也要认正文里的省名 ---------- */
  console.log('\n【省份联动】');
  const prov = await p.evaluate(() => ({
    gk_js: sourceMatchesProvince('2009年江苏省公务员录用考试《行测》题（B类）', '江苏'),
    gk_sh: sourceMatchesProvince('2008年上海市公务员录用考试《行测》题', '江苏'),
    gk_sz: sourceMatchesProvince('2018年深圳市公务员录用考试《行测》题', '深圳'),
    gk_xj: sourceMatchesProvince('2015年新疆维吾尔自治区公务员录用考试《行测》题', '新疆'),
    mk_js: sourceMatchesProvince('2026下半年省考第三十六季行测模考大赛（江苏B卷）', '江苏'),
    mk_scy: sourceMatchesProvince('2026下半年省考第三十六季行测模考大赛（四川卷）', '江苏'),
    js_sydw: sourceMatchesProvince('2025年江苏事业单位统考《综合知识和能力素质》模考大赛（第一季）', '江苏'),
    gk_guokao: sourceMatchesProvince('2008年国家公务员录用考试《行测》题', '国考'),
    js_guokao: sourceMatchesProvince('2009年江苏省公务员录用考试《行测》题（B类）', '国考'),
    js_shengkao: sourceMatchesProvince('2009年江苏省公务员录用考试《行测》题（B类）', '省考'),
    guokao_shengkao: sourceMatchesProvince('2008年国家公务员录用考试《行测》题', '省考'),
    all: sourceMatchesProvince('任意来源', 'all')
  }));
  console.log('  ' + JSON.stringify(prov, null, 0));
  check('江苏命中「2009年江苏省…（B类）」（原来 false）', prov.gk_js === true);
  check('江苏不命中上海卷', prov.gk_sh === false);
  check('深圳命中「2018年深圳市…」', prov.gk_sz === true);
  check('新疆命中「新疆维吾尔自治区…」', prov.gk_xj === true);
  check('模考（江苏B卷）仍命中江苏', prov.mk_js === true);
  check('模考四川卷不命中江苏', prov.mk_scy === false);
  check('「江苏事业单位统考」命中江苏（原来 false）', prov.js_sydw === true);
  check('国考命中「国家公务员…」', prov.gk_guokao === true);
  check('江苏省考不命中「国考」', prov.js_guokao === false);
  check('省考命中江苏省考卷', prov.js_shengkao === true);
  check('省考不命中国考卷', prov.guokao_shengkao === false);
  check('全部省份恒为 true', prov.all === true);

  /* ---------- C. 端到端：gk 选「江苏」后来源面板不为空 ---------- */
  console.log('\n【端到端：gk 选江苏】');
  await p.evaluate(z => switchZone(z), 'gk');
  await sleep(900);
  const provSet = await p.evaluate(() => {
    const sel = document.getElementById('provinceFilter');
    const has = [...sel.options].some(o => o.value === '江苏');
    sel.value = '江苏';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    return { has, val: sel.value };
  });
  await sleep(900);
  check('地区下拉里有「江苏」选项', provSet.has === true, provSet.val);

  await p.evaluate(() => document.getElementById('sourceFilter').scrollIntoView({ block: 'center' }));
  await sleep(250);
  const pos = await p.evaluate(() => {
    const r = document.getElementById('sourceFilter').getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  });
  await p.mouse.click(pos.x, pos.y);
  await sleep(500);
  const panel = await p.evaluate(() => ({
    open: !!document.querySelector('#qfSourcePanel.open'),
    opts: [...document.querySelectorAll('#qfSourcePanel.open .qf-opt')].map(o => o.getAttribute('data-v') || ''),
    empty: !!document.querySelector('#qfSourcePanel.open .qf-empty'),
    smt: (document.querySelector('#qfSourcePanel.open .qf-smt') || {}).textContent || ''
  }));
  console.log('  面板选项：' + JSON.stringify(panel.opts));
  check('面板已展开', panel.open === true);
  check('选江苏后来源列表非空（原来会一条不剩）', panel.opts.length > 1 && !panel.empty,
    panel.opts.length + ' 项 / 空态=' + panel.empty);
  check('列表里只剩江苏相关来源',
    panel.opts.filter(Boolean).every(v => v.indexOf('江苏') > -1),
    JSON.stringify(panel.opts.filter(v => v && v.indexOf('江苏') < 0)));

  check('全程无 JS 报错', errs.length === 0, errs.join(' | '));

  await p.screenshot({ path: path.join(__dirname, '..', 'docs', '20261126-来源-其它分区省份联动.png') });
  await b.close();
  console.log(fails === 0 ? '\n全部通过' : '\n失败 ' + fails + ' 项');
  process.exit(fails === 0 ? 0 : 1);
})();
