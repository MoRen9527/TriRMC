// ── O2 件①③ ignitionGate 接线白盒+集成案族（CTO 定形 bf5f57d82·追认承录 2e1704d17） ──
// 覆盖: collectIgnitionEvidence 文件面采集（四字段对表形）+ runLoop 起跑区接线
//   （证据齐放行/三拒形各一/journal ignition_refused 事件断言/feed 锚匹配放行/漂移拒
//   ignition_refused_input_anchor_mismatch/rc.2 参考注只注不入/gate 优先序）。
// D-46：本件零密值零原始 payload dump（stub 白名单形）。

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {
  runLoop, collectIgnitionEvidence,
  type RoundRunnerIo, type ChainRunner, type RunResult, type RoundParams,
  type IgnitionEvidence,
} from '../../src/fade001/round_runner.js';

process.env.FADE_COST_PREAUTH_GATE = '0';   // 照先例：cost 闸不涉本案域（C6 专项在 c5-c10-gates.test.ts）

const NOW = '2026-12-16T00:00:00Z';

// ── 基建（借 round_runner.test.ts mock 形） ─────────────────────────────

interface CallRec { params: RoundParams; resumeStage: number | null; }

function makeRunner(script: Array<Partial<RunResult> & { verdict?: string }>): { runner: ChainRunner; calls: CallRec[] } {
  const calls: CallRec[] = [];
  let i = 0;
  return {
    calls,
    runner: {
      async run(params, resumeStage) {
        calls.push({ params, resumeStage });
        const s = script[Math.min(i, script.length - 1)];
        i += 1;
        const r: RunResult = {
          ok: s.ok ?? true,
          run_dir: s.run_dir ?? `rd-${calls.length}`,
          aggregate: { verdict: s.verdict ?? (s.aggregate?.verdict ?? 'continue'), average: s.aggregate?.average },
          err: s.err,
        };
        return r;
      },
    },
  };
}

let root: string;        // queueRoot（tmp）
let runDir: string;      // run 卷（tmp 子目录·params.runDir 面）

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'ign-wb-'));
  runDir = mkdtempSync(path.join(tmpdir(), 'ign-run-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  rmSync(runDir, { recursive: true, force: true });
});

function seedFlag(flag: 'test' | 'debug'): void {
  mkdirSync(path.join(root, 'state'), { recursive: true });
  writeFileSync(path.join(root, 'state', 'flag.json'),
    JSON.stringify({ flag, authority_ref: 'CEO令:test-anchor', switched_at: NOW }, null, 2), 'utf8');
}

function makeIo(runner: ChainRunner, ignitionProbe?: (params: RoundParams) => IgnitionEvidence): RoundRunnerIo {
  const io: RoundRunnerIo = { queueRoot: root, chainRunner: runner, nowIso: () => NOW };
  if (ignitionProbe) io.ignitionProbe = ignitionProbe;
  return io;   // activationProbe 未注入=D6 零闸照跑（既有语义·本案域不涉）
}

const GOOD_EV: IgnitionEvidence = { base_commit: 'a1'.repeat(20), head_commit: 'b2'.repeat(20), closeout_ready: true, ceo_approved: true };

function journalLines(): Array<Record<string, unknown>> {
  const p = path.join(runDir, 'chain-journal.jsonl');
  if (!existsSync(p)) return [];
  return readFileSync(p, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as Record<string, unknown>);
}

// ── 采集函数白盒（文件面·tmp run 卷） ──────────────────────────────────

describe('collectIgnitionEvidence 文件面采集', () => {
  it('a. run_state=ok+close-acceptance 在+decision=approved+revParse 注入→四字段全真', () => {
    writeFileSync(path.join(runDir, 'manifest.json'), JSON.stringify({ run_state: 'ok' }), 'utf8');
    writeFileSync(path.join(runDir, 'close-acceptance.json'), JSON.stringify({ total: 9 }), 'utf8');
    writeFileSync(path.join(runDir, 'ceo-ruling.json'), JSON.stringify({ decision: 'approved' }), 'utf8');
    const ev = collectIgnitionEvidence(runDir, { revParse: (ref) => (ref === 'HEAD' ? 'h'.repeat(40) : ref) });
    assert.strictEqual(ev.closeout_ready, true);
    assert.strictEqual(ev.ceo_approved, true);
    assert.strictEqual(ev.base_commit, 'h'.repeat(40));
    assert.strictEqual(ev.head_commit, 'h'.repeat(40));
  });
  it('b. 缺 close-acceptance→closeout_ready=false', () => {
    writeFileSync(path.join(runDir, 'manifest.json'), JSON.stringify({ run_state: 'ok' }), 'utf8');
    writeFileSync(path.join(runDir, 'ceo-ruling.json'), JSON.stringify({ decision: 'approved' }), 'utf8');
    const ev = collectIgnitionEvidence(runDir, { revParse: () => 'h'.repeat(40) });
    assert.strictEqual(ev.closeout_ready, false);
    assert.strictEqual(ev.ceo_approved, true);
  });
  it('c. manifest run_state=failed→closeout_ready=false（合取形）', () => {
    writeFileSync(path.join(runDir, 'manifest.json'), JSON.stringify({ run_state: 'failed' }), 'utf8');
    writeFileSync(path.join(runDir, 'close-acceptance.json'), JSON.stringify({ total: 1 }), 'utf8');
    const ev = collectIgnitionEvidence(runDir, { revParse: () => 'h'.repeat(40) });
    assert.strictEqual(ev.closeout_ready, false);
  });
  it('d. decision=continue（轮间续跑批）→ceo_approved=false', () => {
    writeFileSync(path.join(runDir, 'manifest.json'), JSON.stringify({ run_state: 'ok' }), 'utf8');
    writeFileSync(path.join(runDir, 'close-acceptance.json'), JSON.stringify({}), 'utf8');
    writeFileSync(path.join(runDir, 'ceo-ruling.json'), JSON.stringify({ decision: 'continue' }), 'utf8');
    const ev = collectIgnitionEvidence(runDir, { revParse: () => 'h'.repeat(40) });
    assert.strictEqual(ev.ceo_approved, false);
  });
  it('e. manifest 带 commit 字段（假设未来形）→优先确定性面·revParse 零调', () => {
    writeFileSync(path.join(runDir, 'manifest.json'),
      JSON.stringify({ run_state: 'ok', base_commit: 'm1', head_commit: 'm2' }), 'utf8');
    let rpCalls = 0;
    const ev = collectIgnitionEvidence(runDir, { revParse: () => { rpCalls += 1; return 'x'; } });
    assert.strictEqual(ev.base_commit, 'm1');
    assert.strictEqual(ev.head_commit, 'm2');
    assert.strictEqual(rpCalls, 0);
  });
  it('f. 卷全缺→零抛形·字段如实空/false', () => {
    const ev = collectIgnitionEvidence(runDir, { revParse: () => { throw new Error('no git'); } });
    assert.strictEqual(ev.base_commit, '');
    assert.strictEqual(ev.head_commit, '');
    assert.strictEqual(ev.closeout_ready, false);
    assert.strictEqual(ev.ceo_approved, false);
  });
});

// ── runLoop 起跑区接线集成案 ───────────────────────────────────────────

describe('runLoop R3 点火闸接线（起跑区第四闸）', () => {
  it('g. 证据齐→放行进轮（calls>=1·exit 非 failed）', async () => {
    seedFlag('test');
    const { runner, calls } = makeRunner([{ verdict: 'loop_exit' }, { verdict: 'loop_exit' }]);
    const out = await runLoop(makeIo(runner, () => GOOD_EV),
      { params: { run_id: 'g1', runDir } });
    assert.notStrictEqual(out.exit?.kind, 'failed');
    assert.ok(calls.length >= 1);
  });
  it('h. base=head 拒→exit failed+journal ignition_refused（no_change_evidence·detail 随）', async () => {
    seedFlag('test');
    const { runner, calls } = makeRunner([{ verdict: 'loop_exit' }]);
    const out = await runLoop(makeIo(runner, () => ({ ...GOOD_EV, base_commit: 'same', head_commit: 'same' })),
      { params: { run_id: 'h1', runDir } });
    assert.strictEqual(out.exit?.kind, 'failed');
    assert.ok(String(out.exit.detail).includes('ignition_refused_no_change_evidence'));
    assert.strictEqual(calls.length, 0);   // 点火链中止·链未发起
    const ev = journalLines().filter((j) => j.event === 'ignition_refused');
    assert.strictEqual(ev.length, 1);
    assert.strictEqual(ev[0].code, 'ignition_refused_no_change_evidence');
    assert.ok(String(ev[0].detail).length > 0);
  });
  it('i. closeout 未 ready 拒', async () => {
    seedFlag('test');
    const { runner } = makeRunner([{ verdict: 'loop_exit' }]);
    const out = await runLoop(makeIo(runner, () => ({ ...GOOD_EV, closeout_ready: false })),
      { params: { run_id: 'i1', runDir } });
    assert.strictEqual(out.exit?.kind, 'failed');
    assert.ok(String(out.exit.detail).includes('ignition_refused_no_change_evidence'));
  });
  it('j. CEO 批未在拒', async () => {
    seedFlag('test');
    const { runner } = makeRunner([{ verdict: 'loop_exit' }]);
    const out = await runLoop(makeIo(runner, () => ({ ...GOOD_EV, ceo_approved: false })),
      { params: { run_id: 'j1', runDir } });
    assert.strictEqual(out.exit?.kind, 'failed');
    assert.ok(String(out.exit.detail).includes('ignition_refused_no_change_evidence'));
  });
  it('k. ignitionProbe 未注入→零闸照跑（回退形·与 activationProbe 同语义）', async () => {
    seedFlag('test');
    const { runner, calls } = makeRunner([{ verdict: 'loop_exit' }, { verdict: 'loop_exit' }]);
    const out = await runLoop(makeIo(runner), { params: { run_id: 'k1', runDir } });
    assert.notStrictEqual(out.exit?.kind, 'failed');
    assert.ok(calls.length >= 1);
  });
  it('l. 件③ feed 锚匹配→放行（sha256 字节级对表）', async () => {
    seedFlag('test');
    const feedPath = path.join(runDir, 'feed.json');
    const feedBytes = Buffer.from('{"opinions_total":75}', 'utf8');
    writeFileSync(feedPath, feedBytes);
    const sha = createHash('sha256').update(feedBytes).digest('hex');
    const { runner, calls } = makeRunner([{ verdict: 'loop_exit' }, { verdict: 'loop_exit' }]);
    const out = await runLoop(makeIo(runner, () => GOOD_EV),
      { params: { run_id: 'l1', runDir, input_anchor: { path: feedPath, sha256: sha } } });
    assert.notStrictEqual(out.exit?.kind, 'failed');
    assert.ok(calls.length >= 1);
  });
  it('m. 件③ feed 锚漂移→拒 ignition_refused_input_anchor_mismatch+journal', async () => {
    seedFlag('test');
    const feedPath = path.join(runDir, 'feed.json');
    writeFileSync(feedPath, Buffer.from('{"opinions_total":75}', 'utf8'));
    const { runner, calls } = makeRunner([{ verdict: 'loop_exit' }]);
    const out = await runLoop(makeIo(runner, () => GOOD_EV),
      { params: { run_id: 'm1', runDir, input_anchor: { path: feedPath, sha256: '0'.repeat(64) } } });
    assert.strictEqual(out.exit?.kind, 'failed');
    assert.ok(String(out.exit.detail).includes('ignition_refused_input_anchor_mismatch'));
    assert.strictEqual(calls.length, 0);
    const ev = journalLines().filter((j) => j.event === 'ignition_refused');
    assert.strictEqual(ev.length, 1);
    assert.strictEqual(ev[0].code, 'ignition_refused_input_anchor_mismatch');
    assert.ok(String(ev[0].detail).includes('input 锚漂移'));
  });
  it('n. rc2_ref_note→journal 只注不入（不阻判定）', async () => {
    seedFlag('test');
    const { runner, calls } = makeRunner([{ verdict: 'loop_exit' }, { verdict: 'loop_exit' }]);
    const out = await runLoop(makeIo(runner, () => GOOD_EV),
      { params: { run_id: 'n1', runDir, rc2_ref_note: 'rc.2 两席意见=参考面不入正式输入（BOD 令）' } });
    assert.notStrictEqual(out.exit?.kind, 'failed');
    assert.ok(calls.length >= 1);
    const notes = journalLines().filter((j) => j.event === 'rc2_ref_note');
    assert.strictEqual(notes.length, 1);
    assert.ok(String(notes[0].note).includes('参考面'));
  });
  it('o. gate 拒优先序：base=head+feed 锚漂移同带→先 gate 拒', async () => {
    seedFlag('test');
    const { runner } = makeRunner([{ verdict: 'loop_exit' }]);
    const out = await runLoop(makeIo(runner, () => ({ ...GOOD_EV, base_commit: 's', head_commit: 's' })),
      { params: { run_id: 'o1', runDir, input_anchor: { path: path.join(runDir, 'nope.json'), sha256: '0'.repeat(64) } } });
    assert.strictEqual(out.exit?.kind, 'failed');
    assert.ok(String(out.exit.detail).includes('ignition_refused_no_change_evidence'));
    assert.ok(!String(out.exit.detail).includes('input_anchor_mismatch'));
  });
});
