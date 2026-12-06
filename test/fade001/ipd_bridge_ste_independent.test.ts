// STE 独立复证件 · fe2-4 ipd_bridge（fe2-5 assurance·非作者手测形）
// 覆盖：R4 五链逐环缺全谱／R3 点火门四缺逐案／R6 单源两缺／缺一 chain_end 信号面
import { test } from 'node:test';
import assert from 'node:assert';
import { bridgeFiveChain, ignitionGate, assertSingleJournalSource } from '../../src/fade001/ipd_bridge.js';

const FULL = { advance_in: true, dispatch_out: true, fade10_running: true, receipt_in: true, advance2_out: true };

test('S-fe2-1 R4 五链全齐=ok', () => {
  const r = bridgeFiveChain(FULL);
  assert.equal(r.ok, true);
  assert.deepStrictEqual(r.missing, []);
});

test('S-fe2-2 R4 五链逐环缺（各缺一→missing 具名）', () => {
  for (const k of Object.keys(FULL)) {
    const sig: Record<string, boolean> = { ...FULL };
    sig[k] = false;
    const r = bridgeFiveChain(sig);
    assert.equal(r.ok, false, k + ' 缺应拒');
    assert.deepStrictEqual(r.missing, [k], k + ' missing 具名');
  }
});

test('S-fe2-3 R4 全缺=ok:false missing 五名', () => {
  const r = bridgeFiveChain({});
  assert.equal(r.ok, false);
  assert.equal(r.missing.length, 5);
});

test('S-fe2-4 R3 点火门全证据=放行', () => {
  const r = ignitionGate({ base_commit: 'aaa', head_commit: 'bbb', closeout_ready: true, ceo_approved: true });
  assert.equal(r.ok, true);
  assert.equal(r.code, 'ok');
});

test('S-fe2-5 R3 点火门四缺逐案拒（同码 ignition_refused_no_change_evidence）', () => {
  const cases = [
    { base_commit: '', head_commit: 'bbb', closeout_ready: true, ceo_approved: true },      // base 空
    { base_commit: 'aaa', head_commit: '', closeout_ready: true, ceo_approved: true },      // head 空
    { base_commit: 'aaa', head_commit: 'aaa', closeout_ready: true, ceo_approved: true },   // base==head
    { base_commit: 'aaa', head_commit: 'bbb', closeout_ready: false, ceo_approved: true },  // closeout 未 ready
    { base_commit: 'aaa', head_commit: 'bbb', closeout_ready: true, ceo_approved: false },  // CEO 未批
  ];
  for (const c of cases) {
    const r = ignitionGate(c);
    assert.equal(r.ok, false, JSON.stringify(c));
    assert.equal(r.code, 'ignition_refused_no_change_evidence');
    assert.ok(r.detail.length > 0);
  }
});

test('S-fe2-6 R6 单源两 journal 各齐=ok', () => {
  const r = assertSingleJournalSource([{ event: 'ipd_gate' }], [{ event: 'chain_start' }, { event: 'stage_ok' }]);
  assert.equal(r.ok, true);
});

test('S-fe2-7 R6 单源逐缺（IPD 缺/fade 缺）', () => {
  const r1 = assertSingleJournalSource([{ event: 'other' }], [{ event: 'chain_start' }]);
  assert.equal(r1.ok, false);
  assert.ok(r1.detail.includes('IPD'));
  const r2 = assertSingleJournalSource([{ event: 'ipd_gate' }], [{ event: 'other' }]);
  assert.equal(r2.ok, false);
  assert.ok(r2.detail.includes('fade'));
});
