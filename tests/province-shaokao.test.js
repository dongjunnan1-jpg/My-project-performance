'use strict';
/* 回归测试：地区筛选新增的「省考」聚合项（2026-11-04）
   背景：地区下拉原来只有「国考」+ 各省份。用户要求加一个「省考」，
   位置固定在国考之后（第二位），用来一次性筛出所有省考题。
   口径（与题目过滤、来源建议两处共用）：
     · 省考 = 除国考以外的地方考试题（qzProv() !== '国考'）；
     · 单省筛选行为不变（仍是 qzProv() === 省份）；
     · 国考与省考互斥、且两者相加 = 全量，不重不漏。
   本测试锁住三点：选项顺序、互斥与覆盖、单省口径零改动。 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function extractFunction(name) {
  const declaration = new RegExp(`^(?:async\\s+)?function\\s+${name}\\b`, 'm');
  const match = declaration.exec(html);
  assert.ok(match, `Could not find production function ${name}`);
  const end = html.indexOf('\n}', match.index);
  assert.ok(end > 0, `Could not find end of production function ${name}`);
  return html.slice(match.index, end + 2);
}

/* [FIX 2026-12-01] testProvince 引用 var CITY_PROV / var CITY_NEED_SHI（20261127 引入），
   旧版没抽进来，市名分支一走就 ReferenceError（HEAD 起本测试就 fail 3，属旧账一并修）。 */
function extractVar(name) {
  const declaration = new RegExp(`^var\\s+${name}\\s*=`, 'm');
  const match = declaration.exec(html);
  assert.ok(match, `Could not find production var ${name}`);
  const end = html.indexOf('\n};', match.index);
  assert.ok(end > 0, `Could not find end of production var ${name}`);
  return html.slice(match.index, end + 3);
}

const context = { URL, console };
vm.createContext(context);
new vm.Script([
  extractVar('CITY_PROV'),
  extractVar('CITY_NEED_SHI'),
  extractFunction('testProvince'),
  extractFunction('qzProv'),
  // [FIX 2026-12-01] qzProvMatch 现在依赖事业单位卷判定，必须一并抽进来
  extractFunction('isSydwSource'),
  extractFunction('isSydwQ'),
  extractFunction('qzProvMatch'),
  // 选项列表用函数而不是顶层 var：initProvinceFilter() 的调用点在本段之上，
  // var 只有声明提升没有赋值提升，取到 undefined 会让下拉被清空。
  extractFunction('objectiveProvinceList')
].join('\n')).runInContext(context);

const { qzProv, qzProvMatch } = context;

test('地区选项顺序：国考第一、省考第二', function () {
  const list = context.objectiveProvinceList();
  assert.equal(list[0], '国考');
  assert.equal(list[1], '省考');
  assert.ok(list.indexOf('江苏') > 1, '省份仍应排在省考之后');
  assert.equal(new Set(list).size, list.length, '选项不应重复');
});

test('国考题只归「国考」，不归「省考」', function () {
  const q = { source: '2026年国家公务员录用考试《行测》题（副省级）第12题' };
  assert.equal(qzProv(q), '国考');
  assert.equal(qzProvMatch(q, '国考'), true);
  assert.equal(qzProvMatch(q, '省考'), false);
});

test('省考题归「省考」，同时仍属该省份', function () {
  const q = { source: '2008年广西壮族自治区公务员录用考试《行测》题第20题' };
  assert.equal(qzProv(q), '广西');
  assert.equal(qzProvMatch(q, '省考'), true);
  assert.equal(qzProvMatch(q, '广西'), true);
  assert.equal(qzProvMatch(q, '国考'), false);
});

/* [FIX 2026-12-01] 旧断言预期 qzProv===''；20261127 市别名表上线后广州市考正确归
   「广东」（909 条历史市考不再落空）。本测试改为锁现行口径：市考归省、仍归省考、不归国考。 */
test('无省名的市考卷归省考而不是国考（市别名表口径）', function () {
  const q = { source: '2018年广州市公务员录用考试《行测》题（3月25日网友回忆版）第26题' };
  assert.equal(qzProv(q), '广东');
  assert.equal(qzProvMatch(q, '省考'), true);
  assert.equal(qzProvMatch(q, '国考'), false);
});

test('国考与省考互斥，且不重不漏', function () {
  const samples = [
    { source: '2026年国家公务员录用考试《行测》题第1题' },
    { source: '2021年江苏公务员录用考试《行测》题第3题' },
    { source: '2019年联考《行测》题（陕西卷）第9题' },
    { source: '' }
  ];
  samples.forEach(function (q) {
    const isGk = qzProvMatch(q, '国考');
    const isSk = qzProvMatch(q, '省考');
    assert.notEqual(isGk, isSk, '任一题必须恰好落入国考或省考之一：' + q.source);
  });
});

/* [FIX 2026-12-01] 事业单位卷：既不归国考也不归省考，单列「事业单位」聚合项 */
test('事业单位卷不归国考/省考，归「事业单位」聚合项', function () {
  const samples = [
    '2025年上半年事业单位联考E类职测模考大赛（第二季）第1题',
    '2024年《职业能力倾向测验》模考大赛（第十一季）第1题',
    '2019年2月23日北海航海保障中心事业单位招聘工作人员《职业能力测试》笔试试题第1题'
  ];
  samples.forEach(function (s) {
    const q = { source: s };
    assert.equal(qzProvMatch(q, '国考'), false, '国考不得吸事业单位卷：' + s);
    assert.equal(qzProvMatch(q, '省考'), false, '省考不得吸事业单位卷：' + s);
    assert.equal(qzProvMatch(q, '事业单位'), true, '事业单位聚合项：' + s);
  });
});

test('单省筛选口径与改动前完全一致（qzProvMatch === qzProv 比较）', function () {
  const provinces = ['辽宁', '北京', '上海', '江苏', '广东', '深圳', '新疆', '西藏'];
  const samples = [
    '2008年广西壮族自治区公务员录用考试《行测》题第20题',
    '2026年国家公务员录用考试《行测》题第1题',
    '2020年江苏省公务员录用考试《行测》题（A类）第5题',
    '2018年广州市公务员录用考试《行测》题第26题',
    '2026年深圳市公务员录用考试《行测》题第2题'
  ];
  provinces.forEach(function (p) {
    samples.forEach(function (source) {
      const q = { source: source };
      assert.equal(qzProvMatch(q, p), qzProv(q) === p, p + ' ← ' + source);
    });
  });
});

test('「全部省份」与空值不过滤', function () {
  const q = { source: '2026年国家公务员录用考试《行测》题第1题' };
  assert.equal(qzProvMatch(q, 'all'), true);
  assert.equal(qzProvMatch(q, ''), true);
});
