// fe2-4 白盒：R4 五链闭环 + R3 点火门（拒/过两态）+ R6 单源断言。
import assert from 'node:assert';
import { test } from 'node:test';
import { bridgeFiveChain, ignitionGate, assertSingleJournalSource } from '../../src/fade001/ipd_bridge.js';

test('R4 五链闭环：五面全齐=ok／缺一名', () => {
  const ok = bridgeFiveChain({ advance_in: true, dispatch_out: true, fade10_running: true, receipt_in: true, advance2_out: true });
  assert.equal(ok.ok, true);
  const bad = bridgeFiveChain({ advance_in: true, dispatch_out: true, fade10_running: true });
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.missing.sort(), ['advance2_out', 'receipt_in']);
});

test('R3 点火门：无变更证据拒（ignition_refused_no_change_evidence）', () => {
  const r = ignitionGate({ base_commit: 'abc', head_commit: 'abc' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'ignition_refused_no_change_evidence');
  const r2 = ignitionGate({});
  assert.equal(r2.ok, false);
});

test('R3 点火门：有证据但缺 closeout/CEO 批=拒', () => {
  const r = ignitionGate({ base_commit: 'a1', head_commit: 'b2', closeout_ready: false, ceo_approved: true });
  assert.equal(r.ok, false);
  assert.ok(r.detail.includes('closeout') || r.detail.includes('收口'));
});

test('R3 点火门：全证据=放行', () => {
  const r = ignitionGate({ base_commit: 'a1', head_commit: 'b2', closeout_ready: true, ceo_approved: true });
  assert.equal(r.ok, true);
  assert.equal(r.code, 'ok');
});

test('R6 单源断言：两 journal 事件型齐=ok／缺=红', () => {
  const ok = assertSingleJournalSource([{ event: 'ipd_stage_enter' }], [{ event: 'chain_start' }]);
  assert.equal(ok.ok, true);
  const bad = assertSingleJournalSource([{}], []);
  assert.equal(bad.ok, false);
});
