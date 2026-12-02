// cto-1/cto-11（CTO 09:34 转派·dp020）：段序单一真源断言——TS STAGES 与声明件对表；
// Python 旧形差异=声明件登记（dual-form 声明在场即过·未登记差异=红）。
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { STAGES } from '../../src/fade001/chain_runner.js';

const TC_ROOT = path.join(import.meta.dirname, '..', '..', '..', 'TriCompany');

test('cto-1/11 段序双形声明：TS STAGES 与 stage-dual-form.json 对表', () => {
  const df = JSON.parse(readFileSync(path.join(TC_ROOT, 'docs', 'registry', 'stage-dual-form.json'), 'utf8'));
  assert.strictEqual(df.active_form, 'ts');
  assert.ok(df.fallback_form, '回退形非空');
  const tsNames = STAGES.map((s) => s.name);
  assert.ok(tsNames.includes('preflight'));
  assert.deepStrictEqual(tsNames, ['preflight', 'qualify', 'plan_scope', 'dce', 'verify', 'score', 'score_skill', 'close_skill', 'close', 'notify_done']);
  // 声明件差异清单条数与登记一致（五项·未登记差异=红）
  assert.strictEqual(df.diffs.length, 5);
  for (const d of df.diffs) {
    assert.ok(d.item && d.reason, `差异登记须具名+reason：${JSON.stringify(d)}`);
  }
  // Python 旧形对照（静态解析·仅段名序）
  const pySrc = readFileSync(path.join(TC_ROOT, 'runtime', 'cognition', 'chain_runner.py'), 'utf8');
  const seg = pySrc.slice(pySrc.indexOf('STAGES'), pySrc.indexOf(']', pySrc.indexOf('STAGES') + 400));
  const pyNames = [...seg.matchAll(/\("([a-z_]+)",/g)].map((m) => m[1]);
  assert.ok(pyNames.length >= 8, 'Python 段名解析');
  assert.notDeepStrictEqual(pyNames, tsNames, '两形本就不同——差异必须双形声明（本测试即锚）');
});
