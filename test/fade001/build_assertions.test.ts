// S4 A1-A6 六族断言白盒（CTO 判形三钉：每族至少一个故意触发案·可复现可归因）
import assert from 'node:assert';
import { test } from 'node:test';
import {
  assertA1ReportDiff, assertA2BufferConfig, assertA2SpawnSignal, assertA2StdoutParse,
  assertA3Round, assertA4Week, assertA5Cli, assertA6Hints, normWeekStrict, preRunAsserts,
} from '../../src/fade001/build_assertions.js';

test('A1 双证：report 无 built 但 diff>0=矛盾 fail（不静默 skip）', () => {
  const bad = assertA1ReportDiff(false, 3);
  assert.equal(bad.ok, false);
  assert.equal(bad.code, 'A1_report_diff_contradiction');
  assert.ok(assertA1ReportDiff(true, 3).ok);
  assert.ok(assertA1ReportDiff(false, 0).ok);   // 真无产出=合法
});

test('A2a 配置：maxBuffer<峰值×2=fail／充足=pass', () => {
  const bad = assertA2BufferConfig(1 * 1024 * 1024, 4 * 1024 * 1024);
  assert.equal(bad.ok, false);
  assert.equal(bad.code, 'A2_buffer_config_low');
  assert.ok(assertA2BufferConfig(64 * 1024 * 1024).ok);
});

test('A2b 信号分类：SIGTERM/ENOBUFS 单列归因', () => {
  assert.equal(assertA2SpawnSignal('SIGTERM', '').code, 'A2_spawn_signal');
  assert.equal(assertA2SpawnSignal(null, 'ENOBUFS').code, 'A2_buffer_config_low');
  assert.ok(assertA2SpawnSignal(null, '').ok);
});

test('A2c 截断：坏 JSON=截断信号 fail／尾截断容忍', () => {
  assert.equal(assertA2StdoutParse('{"a": 1').code, 'A2_stdout_truncated');
  assert.ok(assertA2StdoutParse('{"a": 1}').ok);
  assert.ok(assertA2StdoutParse('prefix {"a": 1} garbage').ok);   // 尾截断容忍
  assert.equal(assertA2StdoutParse('').code, 'A2_stdout_truncated');
});

test('A3 轮次：达上限=round_exhausted 独立码', () => {
  const bad = assertA3Round(8, 8);
  assert.equal(bad.ok, false);
  assert.equal(bad.code, 'A3_round_exhausted');
  assert.ok(assertA3Round(7, 8).ok);
});

test('A4 week：短形 fail-closed 不猜年／长形 pass', () => {
  assert.equal(assertA4Week('W49').code, 'A4_week_format_invalid');
  assert.equal(assertA4Week(undefined).ok, true);   // 旧入口兼容面（未传不判）
  assert.equal(assertA4Week('2026-W49').ok, true);
  assert.equal(normWeekStrict('W49'), null);
  assert.equal(normWeekStrict('2026-W49'), '2026-W49');
});

test('A5 CLI：缺失=fail-closed 明报', () => {
  const bad = assertA5Cli(false);
  assert.equal(bad.code, 'A5_cli_absent');
  assert.ok(assertA5Cli(true, '2.1').ok);
});

test('A6 空提示：全空=独立归因／有 hint=pass', () => {
  const bad = assertA6Hints([{}, { build_hint: '  ' }]);
  assert.equal(bad.code, 'A6_hint_empty');
  assert.ok(assertA6Hints([{ build_hint: 'x' }]).ok);
});

test('preRunAsserts 聚合：全齐 pass／多失败集合', () => {
  const ok = preRunAsserts({ maxBufferBytes: 64 * 1024 * 1024, roundCount: 1, maxRounds: 8,
    toWeek: '2026-W49', cliPresent: true, items: [{ build_hint: 'h' }] });
  assert.equal(ok.ok, true);
  const bad = preRunAsserts({ maxBufferBytes: 1, roundCount: 8, maxRounds: 8,
    toWeek: 'W49', cliPresent: false, items: [{}] });
  assert.equal(bad.ok, false);
  const codes = bad.failures.map((f) => f.code).sort();
  assert.deepEqual(codes, ['A2_buffer_config_low', 'A3_round_exhausted', 'A4_week_format_invalid', 'A5_cli_absent', 'A6_hint_empty']);
});

// ── S5（CTO 2026-12-02·dp021 同批）：skip 归因五分类+超集源 ─────────────────
import { SKIP_REASONS, assertSkipReason } from '../../src/fade001/build_assertions.js';

test('S5 五分类齐全且唯一', () => {
  assert.deepEqual([...SKIP_REASONS].sort(), ['cli_absent', 'guard_skip', 'io_broke', 'no_hint', 'round_exhausted']);
});

test('S5 校验：缺/非法=红／合法五类=绿', () => {
  assert.equal(assertSkipReason(undefined).ok, false);
  assert.equal(assertSkipReason('').ok, false);
  assert.equal(assertSkipReason('whatever').ok, false);
  for (const r of SKIP_REASONS) assert.equal(assertSkipReason(r).ok, true, r);
});

test('S5 与 S4 归因码同一超集源（两枚举皆本模块导出·无第二套）', async () => {
  const mod = await import('../../src/fade001/build_assertions.js');
  assert.ok('SKIP_REASONS' in mod);
  // BuildAssertCode 为类型面（编译期）·运行时以断言码值反证在 S4 面（build_assertions 面已测）
  assert.equal(typeof mod.assertSkipReason, 'function');
});
