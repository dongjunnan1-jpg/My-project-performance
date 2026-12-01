/**
 * 回归：市考卷（只有市名、没有省名）要归到所属省份，不能落进「地区未知」 —— 2026-11-27
 *
 * 用户反馈：选了「地区未知」，里面却有「2018年广州市公务员录用考试《行测》题」这类
 *   来源明显带地区的题。
 *
 * 原因（已核实）：testProvince 只认 31 个省级名 + 深圳；广州卷卷名里没有「广东」二字，
 *   于是被判成「无地区」。实测行测总库 51917 题里，地区未知 1639 条中有 909 条是
 *   广州历年市考（2012–2018 七套），占 55%。
 * 修法：加 CITY_PROV 表（市 → 省），省名匹配失败后再查市名。
 *
 * 断言：
 *   A. testProvince 单元级：广州→广东、南京→江苏、吉林市→吉林；联考/空 source 仍为 ''；
 *      易误判词（朝阳、白银）不进表，返回 ''；深圳不被市级表改写成广东。
 *   B. 端到端：广州卷归广东，地区未知只剩「联考 + 空 source」两题；
 *   C. 选「地区未知」列表里不含广州题；选「广东」能查到广州题；
 *   D. 账目仍成立：各省相加 + 地区未知 == 省考，省考 + 国考 == 全部。
 *   E. 歧义市名（北海/中山/黄山…）必须带「市」才算匹配：「北海航海保障中心」「中山大学」
 *      不能归省（事业单位库实测 194 题被「北海」误吞）。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/province-city-alias.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/2800题_官方分类版/2800题_合并.json';
const TMP = path.join(os.tmpdir(), 'province-city-alias-test');

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

// fixture：3 道广州卷 + 1 道政法干警联考 + 1 道北海航海保障中心（机构名带市名）
//        + 1 道空 source + 1 道广东省考 + 1 道北京 + 1 道国考
function buildFixture() {
  if (!fs.existsSync(SRC)) return null;
  const src = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const spec = [
    ['2018年广州市公务员录用考试《行测》题（3月24日网友回忆版）第1题', 'gz'],
    ['2013年广州市公务员录用考试《行测》题第54题', 'gz'],
    ['2012年广州市公务员录用考试《行测》题第41题', 'gz'],
    ['2015年9月政法干警联考《行政职业能力测验》试卷第10题', 'unknown'],
    ['2019年2月23日北海航海保障中心事业单位招聘工作人员《职业能力测试》笔试试题第1题', 'unknown'],
    ['', 'unknown'],
    ['2019年广东省公务员录用考试《行测》题（县级）第5题', 'gd'],
    ['2017年北京市公务员录用考试《行测》题第9题', 'bj'],
    ['2023年国家公务员录用考试《行测》（副省）第9题', 'gk']
  ];
  const rows = spec.map(([source, tag], i) => {
    const q = JSON.parse(JSON.stringify(src.questions[i * 5]));   // 拉开取样，避免 id 重复被去重
    q.source = source;
    q.__tag = tag;
    return q;
  });
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, '行测_市考归属测试' + rows.length + '题.json');
  fs.writeFileSync(file, JSON.stringify({ name: '行测_市考归属测试', questionCount: rows.length, questions: rows }));
  return { file, total: rows.length, gz: 3, unknown: 3, gd: 4, bj: 1, gk: 1 };
}

const texts = p => p.evaluate(() => {
  const sel = document.getElementById('provinceFilter');
  const out = {};
  for (const o of sel.options) {
    if (o.value === 'all') continue;
    const m = String(o.textContent).match(/^(.*?)\s*\((\d+)题\)$/);
    out[o.value] = m ? { label: m[1].trim(), n: Number(m[2]) } : { label: String(o.textContent).trim(), n: null };
  }
  return out;
});

(async () => {
  const fx = buildFixture();
  if (!fx) { console.error('源题库不存在：' + SRC); process.exit(2); }

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { await d.dismiss(); });

  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);

  // —— A：testProvince 单元级 ——
  const cases = await p.evaluate(() => {
    const c = (s) => testProvince(s);
    return {
      gz: c('2018年广州市公务员录用考试《行测》题（3月24日网友回忆版）第1题'),
      gzOld: c('2013年广州市公务员录用考试《行测》题第54题'),
      nj: c('2021年南京市事业单位公开招聘考试第3题'),
      jl: c('2022年吉林省吉林市事业单位考试第2题'),
      liankao: c('2015年9月政法干警联考《行政职业能力测验》试卷第10题'),
      empty: c(''),
      sz: c('2020年深圳市公务员录用考试《行测》题第5题'),
      gzGd: c('2019年广东省广州市公务员考试第7题'),
      chaoyang: c('2019年朝阳区事业单位考试第7题'),
      baiyin: c('2019年白银市事业单位考试第7题'),
      bhHanghai: c('2019年2月23日北海航海保障中心事业单位招聘工作人员《职业能力测试》笔试试题第1题'),
      bhShi: c('2021年北海市事业单位公开招聘工作人员考试第1题'),
      zsdx: c('2020年中山大学附属医院招聘考试第1题'),
      cityTable: Object.prototype.hasOwnProperty.call(window, 'CITY_PROV') ? Object.keys(CITY_PROV).length : -1
    };
  });
  check('A1 广州市考 → 广东', cases.gz === '广东', cases.gz);
  check('A2 早年广州市考 → 广东', cases.gzOld === '广东', cases.gzOld);
  check('A3 南京市 → 江苏', cases.nj === '江苏', cases.nj);
  check('A4 吉林市 → 吉林（省名优先，不被市级表改写）', cases.jl === '吉林', cases.jl);
  check('A5 政法干警联考仍为「无地区」', cases.liankao === '', '[' + cases.liankao + ']');
  check('A6 空 source 仍为「无地区」', cases.empty === '', '[' + cases.empty + ']');
  check('A7 深圳仍是深圳（不被市级表并入广东）', cases.sz === '深圳', cases.sz);
  check('A8 省名与市名并存时取省名', cases.gzGd === '广东', cases.gzGd);
  check('A9 易误判词「朝阳区」不进市级表', cases.chaoyang === '', '[' + cases.chaoyang + ']');
  check('A10 易误判词「白银市」不进市级表', cases.baiyin === '', '[' + cases.baiyin + ']');
  check('A11 市级别名表已加载（>200 条）', cases.cityTable > 200, cases.cityTable + ' 条');
  check('A12 「北海航海保障中心」不被当成广西北海', cases.bhHanghai === '', '[' + cases.bhHanghai + ']');
  check('A13 「北海市事业单位」仍归广西（该市名要求带「市」）', cases.bhShi === '广西', cases.bhShi);
  check('A14 「中山大学」不被当成广东中山', cases.zsdx === '', '[' + cases.zsdx + ']');

  // —— 导入 fixture ——
  await p.setInputFiles('#fileInput', [fx.file]);
  for (let i = 0; i < 60; i++) {
    await sleep(400);
    if (await p.evaluate(() => getZoneQuestions('gk', '__all__').length) >= fx.total) break;
  }
  await p.evaluate(() => switchZone('gk'));
  await sleep(1500);

  const loaded = await p.evaluate(() => getZoneQuestions('gk', '__all__').length);
  check('B0 fixture 全部导入', loaded === fx.total, loaded + '/' + fx.total);

  const t = await texts(p);
  console.log('  地区选项:', JSON.stringify(t));

  // —— B：归属正确 ——
  check('B1 广东 == 3 广州卷 + 1 广东省考', t['广东'] && t['广东'].n === fx.gd, t['广东'] && t['广东'].n);
  check('B2 地区未知只剩「联考 + 北海机构 + 空 source」3 题', t['地区未知'] && t['地区未知'].n === fx.unknown, t['地区未知'] && t['地区未知'].n);
  check('B3 北京 1 题', t['北京'] && t['北京'].n === fx.bj, t['北京'] && t['北京'].n);
  check('B4 国考 1 题', t['国考'] && t['国考'].n === fx.gk, t['国考'] && t['国考'].n);
  /* [FIX 2026-12-01] 省考 = 全部 - 国考 - 事业单位卷（事业单位卷单列聚合项，不再混入省考）。
     本夹具里北海航海保障中心事业单位卷 1 题就是事业单位卷。 */
  const sydwN = (t['事业单位'] && t['事业单位'].n) || 0;
  check('B5 省考 == 全部 - 国考 - 事业单位',
    t['省考'] && t['省考'].n === fx.total - fx.gk - sydwN, t['省考'] && t['省考'].n);

  // —— C：点进去看内容 ——
  const pick = async (val) => {
    await p.evaluate((v) => {
      const sel = document.getElementById('provinceFilter');
      sel.value = v;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }, val);
    await sleep(900);
    return p.evaluate(() => filteredQuestions.map(q => String(q.source || '')));
  };
  const unkSrc = await pick('地区未知');
  check('C1 「地区未知」列表里没有「广州市」来源', !unkSrc.some(s => /广州/.test(s)), JSON.stringify(unkSrc));
  check('C2 「地区未知」列表只有 3 题', unkSrc.length === fx.unknown, unkSrc.length);

  const gdSrc = await pick('广东');
  const gzCnt = gdSrc.filter(s => /广州/.test(s)).length;
  check('C3 「广东」里能查到 3 道广州题', gzCnt === fx.gz, gzCnt);
  check('C4 「广东」共 4 题', gdSrc.length === fx.gd, gdSrc.length);

  // —— D：账目 ——
  const t2 = await texts(p);
  await p.evaluate(() => {
    const sel = document.getElementById('provinceFilter');
    sel.value = 'all';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await sleep(700);
  const provKeys = Object.keys(t2).filter(k => k !== '省考' && k !== '国考' && k !== '地区未知' && k !== '事业单位');
  const sumProv = provKeys.reduce((s, k) => s + (t2[k].n || 0), 0) + (t2['地区未知'] ? t2['地区未知'].n : 0);
  /* [FIX 2026-12-01] 新账目：省份与地区未知仍包含事业单位卷（单省筛选行为不变），
     所以 各省相加 + 地区未知 + 国考 == 全部；省考（排除事业单位卷）不再等于各省相加。 */
  const totalAll = await p.evaluate(() => getZoneQuestions('gk', '__all__').length);
  check('D1 各省相加 + 地区未知 + 国考 == 全部',
    sumProv + (t2['国考'] ? t2['国考'].n : 0) === totalAll,
    sumProv + '+' + (t2['国考'] ? t2['国考'].n : 0) + ' vs ' + totalAll);
  const total = await p.evaluate(() => getFiltered(true).length);
  check('D2 省考 + 国考 + 事业单位 == 全部',
    (t2['省考'].n + t2['国考'].n + (t2['事业单位'] ? t2['事业单位'].n : 0)) === total,
    t2['省考'].n + '+' + t2['国考'].n + '+' + (t2['事业单位'] ? t2['事业单位'].n : 0) + ' vs ' + total);

  check('E1 无 JS 报错', errs.length === 0, errs.join(' | '));

  console.log('\n' + (fails === 0 ? '✅ 全部通过' : '❌ 失败 ' + fails + ' 项'));
  await b.close();
  process.exit(fails === 0 ? 0 : 1);
})();
