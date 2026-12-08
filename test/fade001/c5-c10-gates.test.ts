// ── DP-第二轮 C5/C10 门族白盒（任务书 v1.4 C5/C10 行·kickoff 2026-12-07）──
// 断言源：P7（审批链/D-91 落证）/P9（retry_seq/retry_of/failure_class）+修向⑥⑧+v1.5
// 消费戳后移（TC preflight 侧另件）+C10① chain_end 补 retry/failure_class+C10② 派发卷。
// 负路径案=故意留缺陷→断言必须报错·拒因具名（CPO C-b 硬项）。
// 形照 chain_runner.test/round_runner.test 先例（node:test·stub 白名单形·零真实 spawn）。

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  runLoop, readRunnerState, writeRunnerState, readFlag, ensureFlagInit,
  runStateTriSource, classifyRoundFailure, resetRunnerState, tryCharterHook,
  type RoundRunnerIo, type ChainRunner, type RunResult, type RoundParams, type RunnerState,
} from '../../src/fade001/round_runner.js';
import { STAGES, makeChainRunner, type ChainRunnerPaths } from '../../src/fade001/chain_runner.js';

const NOW = '2026-12-07T00:00:00Z';   // D-47 断言锚：nowIso 原值粘贴形

// ── round_runner 侧基建（照 round_runner.test 先例形） ──────────────────
function makeRunner(script: Array<Partial<RunResult> & { verdict?: string }>): { runner: ChainRunner; calls: number } {
  const state = { calls: 0 };
  return {
    calls: state.calls,
    runner: {
      async run(_params, _resumeStage) {
        const s = script[Math.min(state.calls, script.length - 1)];
        state.calls += 1;
        return {
          ok: s.ok ?? true,
          run_dir: s.run_dir ?? 'rd',
          aggregate: { verdict: s.verdict ?? 'continue', average: s.aggregate?.average },
          err: s.err,
          failed_stage: s.failed_stage,
        };
      },
    },
  };
}

function makeIo(root: string, runner: ChainRunner): RoundRunnerIo {
  return { queueRoot: root, chainRunner: runner, nowIso: () => NOW };
}

function journalLines(runDir: string): Array<Record<string, unknown>> {
  try {
    return readFileSync(path.join(runDir, 'chain-journal.jsonl'), 'utf8')
      .split('\n').filter((l) => l.trim())
      .map((l) => JSON.parse(l) as Record<string, unknown>);
  } catch { return []; }
}

let root: string;
let rd: string;
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'c510-wb-'));
  rd = path.join(root, 'run-r1');
  mkdirSync(rd, { recursive: true });
});
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

// ── C5② run_state 单源（三账同源判） ──────────────────────────────────
describe('C5② runStateTriSource', () => {
  it('正案：close=succeeded/manifest=ok 归一绿+notify 缺席=合法形', () => {
    writeFileSync(path.join(rd, 'close.json'), JSON.stringify({ run_state: 'succeeded' }));
    writeFileSync(path.join(rd, 'manifest.json'), JSON.stringify({ run_state: 'ok' }));
    const t = runStateTriSource(rd);
    assert.equal(t.ok, true);
    assert.equal(t.close, 'ok');          // succeeded→ok 同语义归一
    assert.equal(t.notify, null);          // 缺席=skipped 合法形
  });

  it('负路径案：manifest≠close=divergent 具名拒（三账异源）', () => {
    writeFileSync(path.join(rd, 'close.json'), JSON.stringify({ run_state: 'ok' }));
    writeFileSync(path.join(rd, 'manifest.json'), JSON.stringify({ run_state: 'failed' }));
    const t = runStateTriSource(rd);
    assert.equal(t.ok, false);
    assert.match(String(t.reason), /run_state_tri_source_divergent/);
  });

  it('负路径案：权威卷 close 缺而后续账在=拒（单源无根）', () => {
    writeFileSync(path.join(rd, 'manifest.json'), JSON.stringify({ run_state: 'ok' }));
    const t = runStateTriSource(rd);
    assert.equal(t.ok, false);
    assert.match(String(t.reason), /close\.json 缺/);
  });
});

// ── C5③ failure_class 分级 ──────────────────────────────────────────
describe('C5③ classifyRoundFailure', () => {
  it('五级判形：partial/门拒/候裁/超时/段败+failed_stage 优先', () => {
    assert.equal(classifyRoundFailure({ err: '段 8 partial（七席未齐）' }), 'run_state_partial');
    assert.equal(classifyRoundFailure({ err: '段 6 门拒（非 pass 止链）' }), 'gate_fail');
    assert.equal(classifyRoundFailure({ err: '段 4 rc=3·halt_pending_ruling（候 COS 裁决）' }), 'halt_pending_ruling');
    assert.equal(classifyRoundFailure({ err: 'ETIMEDOUT spawn 段' }), 'timeout');
    assert.equal(classifyRoundFailure({ err: '其他', failed_stage: 'verify' }), 'stage_fail');
    assert.equal(classifyRoundFailure({}), 'stage_fail');
  });
});

// ── C5⑥ runner-state 归零（rc.2 前置⑧） ─────────────────────────────
describe('C5⑥ resetRunnerState（runLoop wire）', () => {
  function seedState(io: RoundRunnerIo): void {
    ensureFlagInit(io);
    const st: RunnerState = {
      round_count: 7, fuse_marker: true, fail_streak: 3, resume_stage: 7,
      ruling_consumed_ref: 'r1:1', pending_charter_ref: 'charter-x.json', charter_run_id: 'r1',
    } as RunnerState;
    writeRunnerState(io, st);
  }

  it('正案：reset_runner_state=true → 归零+round_count 保持+候裁件保全+journal 留痕', async () => {
    const { runner } = makeRunner([{ ok: true, verdict: 'loop_exit' }]);
    const io = makeIo(path.join(root, 'q'), runner);
    seedState(io);
    const params: RoundParams = { run_id: 'r1', runDir: rd, reset_runner_state: true };
    const out = await runLoop(io, { params });
    assert.equal(out.exit.kind, 'prod');   // fallback 边（grade null+verdict loop_exit）→ 有限轮
    const st2 = readRunnerState(io);
    assert.equal(st2.fuse_marker, false, '假熔断清零（r12 遗留防护）');
    assert.equal(st2.fail_streak, 0);
    assert.equal(st2.resume_stage, null);
    assert.equal(st2.ruling_consumed_ref, null);
    assert.equal(st2.round_count, 7, 'round_count=统计域永不重置（A 件）');
    assert.equal(st2.pending_charter_ref, 'charter-x.json', '候裁件保全（C5① 分判面）');
    const ev = journalLines(rd).filter((e) => e.event === 'runner_state_reset');
    assert.equal(ev.length, 1);
    assert.ok((ev[0].zeroed as string[]).includes('fuse_marker'));
    assert.equal(ev[0].round_count_kept, 7);
  });

  it('负路径案：param 用毕清键——第二轮不再归零（一次性语义）', async () => {
    const { runner } = makeRunner([{ ok: true, verdict: 'loop_exit' }]);
    const io = makeIo(path.join(root, 'q'), runner);
    seedState(io);
    const params: RoundParams = { run_id: 'r1', runDir: rd, reset_runner_state: true };
    await runLoop(io, { params });
    assert.equal(params.reset_runner_state, false, '用毕清键');
    const ev = journalLines(rd).filter((e) => e.event === 'runner_state_reset');
    assert.equal(ev.length, 1);
  });
});

// ── C5③ round_fail journal（retry 三字段·loop 侧） ────────────────────
describe('C5③ round_fail 事件', () => {
  it('负路径案：轮败→round_fail 载 retry_seq/retry_of/failure_class 具名', async () => {
    const { runner } = makeRunner([
      { ok: false, err: '段 8(close_skill) partial（七席未齐·v8 item4）——不发 notify_done' },
    ]);
    const io = makeIo(path.join(root, 'q'), runner);
    ensureFlagInit(io);
    const params: RoundParams = { run_id: 'r1', runDir: rd };
    const out = await runLoop(io, { params });
    assert.equal(out.exit.kind, 'failed');
    const ev = journalLines(rd).filter((e) => e.event === 'round_fail');
    assert.equal(ev.length, 1);
    assert.equal(ev[0].retry_seq, 1);
    assert.equal(ev[0].retry_of, null);
    assert.equal(ev[0].failure_class, 'run_state_partial');
    assert.equal(ev[0].run_id, 'r1');
  });

  it('resume 轮 retry_of=resume-stage-N 形', async () => {
    const { runner } = makeRunner([{ ok: false, err: '段 6 rc=2｜stderr 尾：x' }]);
    const io = makeIo(path.join(root, 'q'), runner);
    ensureFlagInit(io);
    const st = readRunnerState(io);
    st.resume_stage = 7;
    writeRunnerState(io, st);
    await runLoop(io, { params: { run_id: 'r1', runDir: rd } });
    const ev = journalLines(rd).filter((e) => e.event === 'round_fail');
    assert.equal(ev.length, 1);
    assert.equal(ev[0].retry_of, 'resume-stage-7');
  });
});

// ── C5① charter_hook 首份成束分判 ────────────────────────────────────
describe('C5① tryCharterHook 分判门', () => {
  function mkIo2(): RoundRunnerIo {
    return makeIo(path.join(root, 'q2'), { async run() { throw new Error('must-not-run'); } });
  }

  it('负路径案：同 run_id 已有 charter → 第二份 skip+journal 具名（approved 重入形拦）', async () => {
    writeFileSync(path.join(rd, 'opinions.json'), '{}');
    writeFileSync(path.join(rd, 'charter-20261207T000000Z.json'), '{"items":[]}');
    const io = mkIo2();
    const st = readRunnerState(io);
    st.charter_approval = 'APPROVED_CEO';           // 批态绕过旧幂等守卫的重入形
    st.pending_charter_ref = 'x';
    st.charter_run_id = 'r1';
    writeRunnerState(io, st);
    await tryCharterHook(io, st, { run_id: 'r1', runDir: rd });
    const ev = journalLines(rd).filter((e) => e.event === 'charter_skip_second');
    assert.equal(ev.length, 1, '分判门 skip 留痕');
    assert.equal(ev[0].existing, 1);
    const charters = journalLines(rd).length > 0 ? undefined : undefined;
    void charters;
  });

  it('首份照产形：run 零 charter → 门不拦（照产链·generator 面外置）', async () => {
    writeFileSync(path.join(rd, 'opinions.json'), '{}');   // 空意见=generator 拒（fail-closed）
    const io = mkIo2();
    const st = readRunnerState(io);
    await tryCharterHook(io, st, { run_id: 'r1', runDir: rd, tmvRoot: '' });
    const ev = journalLines(rd).filter((e) => e.event === 'charter_skip_second');
    assert.equal(ev.length, 0, '零 charter=首份照产（门不拦）');
  });
});

// ── C5③/C10 chain_runner 侧（journal 事件三字段+chain_end+派发卷） ─────
interface StubBehavior { rc?: number; stdout?: string; write?: string; body?: string; stderr?: string }

function stubAll(runDir: string, behavior: Record<string, StubBehavior>): ChainRunnerPaths {
  const tcRoot = mkdtempSync(path.join(tmpdir(), 'c510-chain-'));
  const cog = path.join(tcRoot, 'runtime', 'cognition');
  mkdirSync(cog, { recursive: true });
  for (const st of STAGES) {
    const b = behavior[st.name] ?? {};
    const lines: string[] = ['import sys, os'];
    if (b.stdout !== undefined) lines.push(`sys.stdout.write(${JSON.stringify(b.stdout)})`);
    if (b.stderr !== undefined) lines.push(`sys.stderr.write(${JSON.stringify(b.stderr)})`);
    if (b.write) {
      lines.push(`os.makedirs(os.path.dirname(${JSON.stringify(b.write)}), exist_ok=True)`);
      lines.push(`open(${JSON.stringify(b.write)}, 'w', encoding='utf-8').write(${JSON.stringify(b.body ?? '{}')})`);
    }
    lines.push(`sys.exit(${b.rc ?? 0})`);
    writeFileSync(path.join(cog, st.script), lines.join('\n'), 'utf8');
  }
  void runDir;
  return { triCompanyRoot: tcRoot, pythonBin: process.platform === 'win32' ? 'python' : 'python3' };
}

function chainBehavior(runDir: string, over: Record<string, StubBehavior> = {}): Record<string, StubBehavior> {
  const b: Record<string, StubBehavior> = {
    preflight: { stdout: '{"gate":"ok"}' },
    qualify: { stdout: '{"qualify":"ok"}' },
  };
  for (const st of STAGES) {
    if (st.redirect) continue;
    const body = st.name === 'close' ? '{"run_state":"ok"}'
      : st.name === 'close_skill' ? '{"verdict":"pass","run_state":"succeeded"}'
        : '{"verdict":"pass"}';
    b[st.name] = { write: path.join(runDir, st.output), body };
  }
  return { ...b, ...over };
}

describe('C5③ chain-journal 事件三字段+chain_end/C10', () => {
  it('负路径案：dce rc=3 → stage_fail 载 retry_seq/retry_of/failure_class=halt_pending_ruling', async () => {
    const paths = stubAll(rd, chainBehavior(rd, {
      dce: { rc: 3, write: path.join(rd, 'dce.json'), body: '{"verdict":"halt_pending_ruling"}' },
    }));
    const runner = makeChainRunner(paths);
    await runner.run({ run_id: 'r1', runDir: rd, fromWeek: 'W49', toWeek: 'W50', startDate: '2026-12-07', tmvRoot: root }, null);
    const ev = journalLines(rd).filter((e) => e.event === 'stage_fail');
    assert.equal(ev.length, 1);
    assert.equal(ev[0].stage, 'dce');
    assert.equal(ev[0].retry_seq, 1);
    assert.equal(ev[0].retry_of, null);
    assert.equal(ev[0].failure_class, 'halt_pending_ruling');
    // CTO 修形令 2026-12-07+12:53 双形归一：anchor=stage:rc:ts 三要素（b5cf84e 归一形承录·事件产生时声明）
    assert.match(String(ev[0].anchor), /^dce:3:\d{4}-\d{2}-\d{2}T/);
  });

  it('正案：全绿链 → chain_end 载 run_state_tri_source（ok）+retry_seq=0+failure_class null', async () => {
    const paths = stubAll(rd, chainBehavior(rd));
    const runner = makeChainRunner(paths);
    const r = await runner.run({ run_id: 'r1', runDir: rd, fromWeek: 'W49', toWeek: 'W50', startDate: '2026-12-07', tmvRoot: root }, null);
    assert.equal(r.ok, true);
    const ev = journalLines(rd).filter((e) => e.event === 'chain_end');
    assert.equal(ev.length, 1);
    const tri = ev[0].run_state_tri_source as Record<string, unknown>;
    assert.equal(tri.ok, true, `tri=${JSON.stringify(tri)}`);
    assert.equal(ev[0].retry_seq, 0);
    assert.equal(ev[0].failure_class, null);
  });

  it('负路径案：close=failed vs manifest=ok → chain_end tri divergent 具名', async () => {
    const paths = stubAll(rd, chainBehavior(rd, {
      close_skill: { write: path.join(rd, 'close.json'), body: '{"verdict":"pass","run_state":"failed"}' },
    }));
    const runner = makeChainRunner(paths);
    await runner.run({ run_id: 'r1', runDir: rd, fromWeek: 'W49', toWeek: 'W50', startDate: '2026-12-07', tmvRoot: root }, null);
    const ev = journalLines(rd).filter((e) => e.event === 'chain_end');
    assert.equal(ev.length, 1);
    const tri = ev[0].run_state_tri_source as Record<string, unknown>;
    assert.equal(tri.ok, false);
    assert.match(String(tri.reason), /run_state_tri_source_divergent/);
  });

  it('C10②：ipd-bridge-signal.json 派发卷落卷（contract v0.2·ok/bridge/retry 齐全）', async () => {
    const paths = stubAll(rd, chainBehavior(rd));
    const runner = makeChainRunner(paths);
    await runner.run({ run_id: 'r1', runDir: rd, fromWeek: 'W49', toWeek: 'W50', startDate: '2026-12-07', tmvRoot: root }, null);
    const p = path.join(rd, 'ipd-bridge-signal.json');
    assert.ok(existsSync(p), '派发卷在');
    const doc = JSON.parse(readFileSync(p, 'utf8')) as Record<string, unknown>;
    assert.equal(doc.run_id, 'r1');
    assert.equal(doc.ok, true);
    assert.match(String(doc.contract), /ipd-bridge-signal v0\.2/);
    const bridge = doc.bridge as Record<string, unknown>;
    assert.equal(bridge.receipt_in, true);
    assert.equal(doc.retry_seq, 0);
  });

  it('C5④ 正案（approval_chain 事件在链 journal·preflight 读数形·既有面复核确认）', async () => {
    const paths = stubAll(rd, chainBehavior(rd));
    const runner = makeChainRunner(paths);
    await runner.run({ run_id: 'r1', runDir: rd, fromWeek: 'W49', toWeek: 'W50', startDate: '2026-12-07', tmvRoot: root }, null);
    const ev = journalLines(rd).filter((e) => e.event === 'approval_chain');
    assert.equal(ev.length, 1, 'approval_chain 事件在（P7 断言·chain-journal 含 approval 事件）');
    assert.equal(ev[0].ruling_state, null);   // stub preflight 无 ceo_ruling 块=null 如实
  });

  it('C5⑤ 正案（D-91 marker 落证·chain_start/chain_end 携带·既有面复核确认）', async () => {
    const paths = stubAll(rd, chainBehavior(rd));
    const runner = makeChainRunner(paths);
    await runner.run({ run_id: 'r1', runDir: rd, fromWeek: 'W49', toWeek: 'W50', startDate: '2026-12-07', tmvRoot: root }, null);
    const start = journalLines(rd).filter((e) => e.event === 'chain_start');
    const end = journalLines(rd).filter((e) => e.event === 'chain_end');
    assert.ok('d91_marker' in start[0], 'chain_start 携 d91_marker');
    assert.ok('d91_marker' in end[0], 'chain_end 携 d91_marker');
    assert.equal((start[0].d91_marker as Record<string, unknown>).state, 'not_configured');   // env 未设=显式态
  });
});

// ── C6 点火闸（strict 形专项案·生产缺省=strict·本文件不设关闸 env） ──────────
import { setFlag } from '../../src/fade001/round_runner.js';

describe('C6 checkCostPreauth 点火闸（strict）', () => {
  const VALID = { approved_by: 'CFO', cap_cny: 10, version_tier: 'prerelease', run_id: 'r1' };

  beforeEach(() => { delete process.env.FADE_MOCK; delete process.env.FADE_COST_PREAUTH_GATE; });
  afterEach(() => { delete process.env.FADE_MOCK; delete process.env.FADE_COST_PREAUTH_GATE; });

  function mkPreauth(doc: Record<string, unknown>): void {
    writeFileSync(path.join(rd, 'cost-preauth.json'), JSON.stringify(doc), 'utf8');
  }

  it('负路径案：test 态零 preauth 件 → 拒点火 cost_preauth_missing', async () => {
    const { runner } = makeRunner([{ ok: true, verdict: 'loop_exit' }]);
    const io = makeIo(path.join(root, 'q'), runner);
    ensureFlagInit(io);
    setFlag(io, 'test', 'CEO令:c6a', readRunnerState(io));
    const out = await runLoop(io, { params: { run_id: 'r1', runDir: rd } });
    assert.equal(out.exit.kind, 'failed');
    assert.match(String(out.exit.detail), /cost_preauth_missing/);
    assert.match(String(out.exit.detail), /C6\/P10 点火闸/);
  });

  it('正案：test 态+有效 preauth → 闸过（chain 走起·fallback prod 边有限轮）', async () => {
    mkPreauth(VALID);
    const { runner } = makeRunner([{ ok: true, verdict: 'loop_exit' }]);
    const io = makeIo(path.join(root, 'q'), runner);
    ensureFlagInit(io);
    setFlag(io, 'test', 'CEO令:c6b', readRunnerState(io));
    const out = await runLoop(io, { params: { run_id: 'r1', runDir: rd } });
    assert.equal(out.exit.kind, 'prod');
    assert.equal(out.rounds_started, 1);
  });

  it('负路径案：run 累计 delta_cny>cap → cost_cap_exceeded 具名拒', async () => {
    mkPreauth(VALID);
    writeFileSync(path.join(rd, 'cost-log.jsonl'),
      JSON.stringify({ delta_cny: 6.0 }) + '\n' + JSON.stringify({ delta_cny: 6.0 }) + '\n', 'utf8');
    const { runner } = makeRunner([{ ok: true, verdict: 'loop_exit' }]);
    const io = makeIo(path.join(root, 'q'), runner);
    ensureFlagInit(io);
    setFlag(io, 'test', 'CEO令:c6c', readRunnerState(io));
    const out = await runLoop(io, { params: { run_id: 'r1', runDir: rd } });
    assert.equal(out.exit.kind, 'failed');
    assert.match(String(out.exit.detail), /cost_cap_exceeded/);
  });

  it('负路径案：cap_cny 坏形 → cap_field_mismatch；mock 双免 → 放行', async () => {
    mkPreauth({ ...VALID, cap_cny: 'abc' });
    const { runner } = makeRunner([{ ok: true, verdict: 'loop_exit' }]);
    const io = makeIo(path.join(root, 'q'), runner);
    ensureFlagInit(io);
    setFlag(io, 'test', 'CEO令:c6d', readRunnerState(io));
    const out = await runLoop(io, { params: { run_id: 'r1', runDir: rd } });
    assert.equal(out.exit.kind, 'failed');
    assert.match(String(out.exit.detail), /cap_field_mismatch/);
    // mock 双免：FADE_MOCK=1 → 闸 exempt（零 preauth 亦放行）
    process.env.FADE_MOCK = '1';
    const io2 = makeIo(path.join(root, 'q2'), makeRunner([{ ok: true, verdict: 'loop_exit' }]).runner);
    ensureFlagInit(io2);
    setFlag(io2, 'test', 'CEO令:c6e', readRunnerState(io2));
    const out2 = await runLoop(io2, { params: { run_id: 'r1', runDir: path.join(root, 'rd2') } });
    assert.equal(out2.exit.kind, 'prod');
  });

  it('debug 态零闸面：零 preauth 不拒（P10 预发布面语义）', async () => {
    const { runner } = makeRunner([{ ok: true, verdict: 'loop_exit' }]);
    const io = makeIo(path.join(root, 'q'), runner);
    ensureFlagInit(io);   // 首轮写 debug
    const out = await runLoop(io, { params: { run_id: 'r1', runDir: rd } });
    assert.equal(out.exit.kind, 'prod');
  });
});
