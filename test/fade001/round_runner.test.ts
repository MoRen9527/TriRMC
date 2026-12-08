// ── FADE-001 D7 节 2b·round_runner 白盒案族 ──
// S4 断言族照铸（D1 卷 cto-round-programming-design-20261119 v3-final §四）：
//   F-1 存取权属门／F-2 四支路由含 FUSE 7→8 边界钉／F-3 程序自动边唯一性／F-4 prod 直走形
//   ＋段级重跑前置真值断言（resume 边）＋款三 fail-closed 断言＋点火/裁决 IO 断言
//   ＋D6 gate 接线断言（勘面卷 §七.2 起跑前置检查位）＋D-47 时刻制断言。
// D-46：本件测试零密值零原始 payload dump（stub 白名单形）。
// 如实注：§一C 双事件 AND 门（cos-evolution-decision）=71f2057 铸形范围外（D1 §一主形照铸·
//   增补形候变更令）——本族不铸不存案·零夹带。

import { describe, it, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  runLoop, readFlag, setFlag, readRunnerState, writeRunnerState, runJointReviewHook, computeJointGrade, ensureFlagInit, runCharterBuild,
  nextFlagEdge, flagApprovalOwner, tryCharterHook, tryCharterMount,
  FUSE_MAX_ROUNDS, EXIT_GATE, RESUME_STAGE_RETRY,
  type RoundRunnerIo, type ChainRunner, type RunResult, type RoundParams,
  type ActivationVerdict, type FlagVolume, type RunnerState,
} from '../../src/fade001/round_runner.js';

// DP-第二轮 C6 回退锚承录：本族=flag/轮转机械面用例（非成本纪律面）——FADE_COST_PREAUTH_GATE=0
// 关闸跑（C6 点火闸自身=专项案族 strict 形验证·c5-c10-gates.test.ts·生产缺省=strict）。
process.env.FADE_COST_PREAUTH_GATE = '0';

const NOW = '2026-11-21T00:00:00Z';   // D-47 断言锚：nowIso 原值粘贴形

// ── 测试基建（stub 白名单形·每案独立 tmp queueRoot） ────────────────────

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

function makeIo(root: string, runner: ChainRunner, probe?: (checks: Record<string, unknown>) => ActivationVerdict): RoundRunnerIo {
  const io: RoundRunnerIo = { queueRoot: root, chainRunner: runner, nowIso: () => NOW };
  if (probe) io.activationProbe = probe;
  return io;
}

let root: string;
beforeEach(() => { root = mkdtempSync(path.join(tmpdir(), 'rr-wb-')); });
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

function seedFlag(vol: Partial<FlagVolume> & { flag: FlagVolume['flag'] }): void {
  mkdirSync(path.join(root, 'state'), { recursive: true });
  writeFileSync(path.join(root, 'state', 'flag.json'), JSON.stringify(vol, null, 2), 'utf8');
}
function seedState(st: Partial<RunnerState>): RunnerState {
  const full: RunnerState = { round_count: 0, resume_stage: null, ...st };
  mkdirSync(path.join(root, 'state'), { recursive: true });
  writeFileSync(path.join(root, 'state', 'runner-state.json'), JSON.stringify(full, null, 2), 'utf8');
  return full;
}
function seedRuling(ruling: string, runId?: string, roundCount = 1): void {
  // DP-030 三绑形：runId 缺省=旧件形（供旧件拒案）
  mkdirSync(path.join(root, 'state'), { recursive: true });
  const doc = runId === undefined
    ? { ruling }
    : { ruling, run_id: runId, round_count: roundCount, signed_at: new Date().toISOString() };
  writeFileSync(path.join(root, 'state', 'ceo-ruling.json'), JSON.stringify(doc, null, 2), 'utf8');
}
function readFlagVol(): FlagVolume {
  return JSON.parse(readFileSync(path.join(root, 'state', 'flag.json'), 'utf8')) as FlagVolume;
}

// ── F-1 存取权属门（D1 §二·切换权=CEO 令 fail-closed） ──────────────────

describe('F-1 flag 存取权属门', () => {
  it('F-1a 无 authority_ref=拒绝（fail-closed）', () => {
    const io = makeIo(root, makeRunner([]).runner);
    assert.throws(() => setFlag(io, 'prod', null), /authority_ref 必载/);
  });
  it('F-1b 空白 ref=拒绝（fail-closed）', () => {
    const io = makeIo(root, makeRunner([]).runner);
    assert.throws(() => setFlag(io, 'test', '   '), /authority_ref 必载/);
  });
  it('F-1c 合法 ref=落卷·switched_at=nowIso 原值粘贴（D-47 断言并案）', () => {
    const io = makeIo(root, makeRunner([]).runner);
    setFlag(io, 'debug', 'CEO令:ns9-01');
    const vol = readFlagVol();
    assert.strictEqual(vol.flag, 'debug');
    assert.strictEqual(vol.authority_ref, 'CEO令:ns9-01');
    assert.strictEqual(vol.switched_at, NOW);        // D-47：件内零推算·调用面现查原值
  });
  it('F-1d 零文件缺省=debug（DP-038/T4 缺省面修订·原 test 直进废）', () => {
    const io = makeIo(root, makeRunner([]).runner);
    assert.deepStrictEqual(readFlag(io), { flag: 'debug' });
  });
  it('F-1e flag 值出四态域=throw（域校验 fail-closed·P4 四态扩展）', () => {
    seedFlag({ flag: 'staging' as unknown as FlagVolume['flag'] });
    const io = makeIo(root, makeRunner([]).runner);
    assert.throws(() => readFlag(io), /出四态域/);
  });
});

// ── F-2 四支路由（225 款二·含 FUSE 7→8 边界钉） ────────────────────────

describe('F-2 四支路由', () => {
  it('F-2a test 支=直进迭代（不候裁决）·round_count 逐轮落卷', async () => {
    seedFlag({ flag: 'test' });   // DP-038：缺省改 debug 后本支须显式 test 态
    const { runner, calls } = makeRunner([{ verdict: 'continue' }, { verdict: 'continue' }, { verdict: 'loop_exit' }]);
    const out = await runLoop(makeIo(root, runner), { params: { run_id: 'a1' } });
    assert.strictEqual(out.exit?.kind, 'prod');
    // b 修后语义（CTO 18:22 施工单）：test 态 EXIT defer 一轮——轮1/2 continue·轮3 loop_exit
    // →pending（轮3 完成·施工步可达）→轮4 起始应用→prod（轮4 不跑链·不计 rounds）
    assert.strictEqual(out.rounds_run, 3);
    assert.strictEqual(readRunnerState(makeIo(root, runner)).round_count, 3);
    assert.strictEqual(calls.length, 3);           // 发起链跑 3 次·完成迭代 3 轮
  });
  it('DP-009 #16 runId 贯穿轮层：链层 params.run_id→runner-state.run_id', async () => {
    seedFlag({ flag: 'debug', authority_ref: 'CEO令:x' });
    seedRuling('continue', 'DP-009-rr-1');
    const { runner } = makeRunner([{ verdict: 'continue' }, { verdict: 'loop_exit' }]);
    await runLoop(makeIo(root, runner), { params: { run_id: 'DP-009-rr-1' } });
    const st = readRunnerState(makeIo(root, runner));
    assert.strictEqual(st.run_id, 'DP-009-rr-1');   // 轮态持久化（恢复锚/回执归属锚）
  });
  it('DP-009 老 state 无 run_id 字段→宽容读+入口补写', async () => {
    seedFlag({ flag: 'debug', authority_ref: 'CEO令:x' });
    seedRuling('continue', 'DP-009-rr-2');
    // 老态：file 里无 run_id 键（#16 前形）
    writeFileSync(path.join(root, 'state', 'runner-state.json'),
      JSON.stringify({ round_count: 3, resume_stage: null }, null, 2), 'utf8');
    const { runner } = makeRunner([{ verdict: 'continue' }, { verdict: 'loop_exit' }]);
    await runLoop(makeIo(root, runner), { params: { run_id: 'DP-009-rr-2' } });
    const st = readRunnerState(makeIo(root, runner));
    assert.strictEqual(st.run_id, 'DP-009-rr-2');   // 老态补写
    assert.strictEqual(st.round_count, 4);          // 既有行为不破（3+1 轮·EXIT 轮零增）
  });
  it('F-2b debug 支 ruling=continue→单轮放行·次轮一纸一轮拒（DP-030 新正形）', async () => {
    seedFlag({ flag: 'debug', authority_ref: 'CEO令:x' });
    seedRuling('continue', 'b1');
    const { runner, calls } = makeRunner([{ verdict: 'continue' }, { verdict: 'continue' }, { verdict: 'loop_exit' }]);
    const out = await runLoop(makeIo(root, runner), { params: { run_id: 'b1' } });
    assert.strictEqual(out.exit, null);              // 次轮裁决已消费→absent 挂起（一纸一轮）
    assert.strictEqual(calls.length, 2);
    assert.strictEqual(readRunnerState(makeIo(root, runner)).ruling_consumed_ref, 'b1:1');  // 消费戳落卷
  });
  it('F-2c debug 支 ruling=terminate→break（failed·round_count 零增）', async () => {
    seedFlag({ flag: 'debug', authority_ref: 'CEO令:x' });
    seedRuling('terminate', 'c1');
    const { runner, calls } = makeRunner([{ verdict: 'continue' }]);
    const out = await runLoop(makeIo(root, runner), { params: { run_id: 'c1' } });
    assert.strictEqual(out.exit?.kind, 'failed');
    assert.match(out.exit?.detail ?? '', /terminate/);
    assert.strictEqual(out.rounds_run, 0);         // terminate return 在 rounds 增前（该轮未完成迭代·照铸形）
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(readRunnerState(makeIo(root, runner)).round_count, 0);  // 判序在 count 增前
  });
  it('F-2d debug 支 ruling=absent（零卷）→挂起不迭代（fail-closed·exit=null）', async () => {
    seedFlag({ flag: 'debug', authority_ref: 'CEO令:x' });
    const { runner, calls } = makeRunner([{ verdict: 'continue' }]);
    const out = await runLoop(makeIo(root, runner), { params: { run_id: 'd1' } });
    assert.strictEqual(out.exit, null);
    assert.strictEqual(out.rounds_run, 0);         // absent return 在 rounds 增前（挂起轮未完成迭代·照铸形）
    assert.strictEqual(readRunnerState(makeIo(root, runner)).round_count, 0);  // 挂起零推进
    assert.strictEqual(calls.length, 1);
  });
test('DP-027 ⓑ M9 三态：test 熔断 / debug 不熔断 / prod 拦截', async () => {
  // ① test 态连续>=8 → 熔断
  seedFlag({ flag: 'test' });
  seedState({ round_count: 8, test_consecutive_rounds: 8 });
  {
    const { runner } = makeRunner([{ verdict: 'continue' }]);
    const out = await runLoop(makeIo(root, runner), { params: { run_id: 'm9a' } });
    assert.strictEqual(out.exit?.kind, 'fuse');
    assert.strictEqual(readRunnerState(makeIo(root, runner)).fuse_marker, true);
  }
  // ② debug 态 round>=8 → 不熔断（审批步节流为界·终止走裁决面）
  const root2 = mkdtempSync(path.join(tmpdir(), 'rr-m9b-'));
  const oldRoot = root;
  root = root2;
  try {
    seedFlag({ flag: 'debug', authority_ref: 'CEO令:m9' });
    seedState({ round_count: 8 });
    seedRuling('terminate', 'm9b');
    const { runner } = makeRunner([{ verdict: 'continue' }]);
    const out = await runLoop(makeIo(root, runner), { params: { run_id: 'm9b' } });
    assert.notStrictEqual(out.exit?.kind, 'fuse');
    assert.ok(!readRunnerState(makeIo(root, runner)).fuse_marker);
  } finally {
    root = oldRoot;
  }
  // ③ prod 态 → 起跑拦截（既有）
  const root3 = mkdtempSync(path.join(tmpdir(), 'rr-m9c-'));
  root = root3;
  try {
    seedFlag({ flag: 'prod' });
    await assert.rejects(
      runLoop(makeIo(root, makeRunner([]).runner), { params: { run_id: 'm9c' } }),
      /prod 不入 loop/,
    );
  } finally {
    root = oldRoot;
  }
});

  it('F-2e FUSE 7→8 边界钉：初值 7 第一轮推进（7→8 不熔）·第二轮毕 8>=8 熔断', async () => {
    seedFlag({ flag: 'test' });   // DP-038：显式 test 态
    seedState({ round_count: 7, test_consecutive_rounds: 7 });   // A 件：连续计数种子
    const { runner } = makeRunner([{ verdict: 'continue' }, { verdict: 'continue' }]);
    const out = await runLoop(makeIo(root, runner), { params: { run_id: 'e1' } });
    assert.strictEqual(out.exit?.kind, 'fuse');
    assert.match(out.exit?.detail ?? '', new RegExp(`round_count=8>=${FUSE_MAX_ROUNDS}`));
    const st = readRunnerState(makeIo(root, runner));
    assert.strictEqual(st.round_count, 8);
    assert.strictEqual(st.fuse_marker, true);        // fuse.marker+pending 冻结落卷
    assert.strictEqual(out.rounds_run, 1);           // 轮 1 完成（rounds 0→1）·轮 2 毕 fuse return 不计
  });
  it('F-2e2 FUSE 即熔：初值 8 第一轮毕即熔', async () => {
    seedFlag({ flag: 'test' });   // DP-038：显式 test 态
    seedState({ round_count: 8, test_consecutive_rounds: 8 });   // A 件：连续计数种子
    const { runner, calls } = makeRunner([{ verdict: 'continue' }]);
    const out = await runLoop(makeIo(root, runner), { params: { run_id: 'e2' } });
    assert.strictEqual(out.exit?.kind, 'fuse');
    assert.strictEqual(out.rounds_run, 0);           // 即熔轮未完成迭代（fuse return 在 rounds 增前·照铸形）
    assert.strictEqual(calls.length, 1);
  });
  it('F-2f EXIT 支 verdict=loop_exit→flag→prod（程序边自动写）', async () => {
    const { runner } = makeRunner([{ verdict: 'loop_exit', run_dir: 'rd-exit' }]);
    const out = await runLoop(makeIo(root, runner), { params: { run_id: 'f1' } });
    assert.strictEqual(out.exit?.kind, 'prod');
    const vol = readFlagVol();
    assert.strictEqual(vol.flag, 'prod');
    assert.strictEqual(vol.authority_ref, 'run:rd-exit');   // debug 态立即边（sanctioned 边 ref 可溯）
  });
});

// ── F-3 程序自动边唯一性（EXIT≥95→prod 唯一 sanctioned 边） ─────────────




test('DP-037/T5 rounds_started 上报面：链中fail轮计入尝试数（rounds_run=0 但 started=1）', async () => {
  seedState({ round_count: 4 });
  const { runner } = makeRunner([{ ok: false }]);
  const out = await runLoop(makeIo(root, runner), { params: { run_id: 't5a' } });
  assert.strictEqual(out.exit?.kind, 'failed');
  assert.strictEqual(out.rounds_run, 0);
  assert.strictEqual(out.rounds_started, 1);       // 尝试轮可见（DP-037）
});

test('DP-037/T5 fuse 即熔：rounds_started 亦计入（attempted=1）', async () => {
  seedFlag({ flag: 'test' });
  seedState({ round_count: 8, test_consecutive_rounds: 8 });
  const { runner } = makeRunner([{ verdict: 'continue' }]);
  const out = await runLoop(makeIo(root, runner), { params: { run_id: 't5b' } });
  assert.strictEqual(out.exit?.kind, 'fuse');
  assert.strictEqual(out.rounds_run, 0);
  assert.strictEqual(out.rounds_started, 1);
});


test('A 件 FUSE 判据：test 连续计数>=8 熔断（round_count 小亦熔=新判据生效）', async () => {
  seedFlag({ flag: 'test' });
  seedState({ round_count: 3, test_consecutive_rounds: 8 });
  const { runner } = makeRunner([{ verdict: 'continue' }]);
  const out = await runLoop(makeIo(root, runner), { params: { run_id: 'a1' } });
  assert.strictEqual(out.exit?.kind, 'fuse');
});

test('A 件 判据=连续计数非 round_count：round_count=100 仅计数 7 → 第 2 轮回合才熔', async () => {
  seedFlag({ flag: 'test' });
  seedState({ round_count: 100, test_consecutive_rounds: 7 });
  const { runner, calls } = makeRunner([{ verdict: 'continue' }]);
  const out = await runLoop(makeIo(root, runner), { params: { run_id: 'a2' } });
  assert.strictEqual(out.exit?.kind, 'fuse');       // 计数达 8 才熔（round_count 100 未提前熔）
  assert.strictEqual(out.rounds_run, 1);            // 仅完成 1 轮（第 2 轮判前熔）
  assert.strictEqual(readRunnerState(makeIo(root, runner)).round_count, 101);   // 累计照常
});

test('A 件 E2 真路径：setFlag→test 即清 0 并持久化（需满 8 新轮才熔）', async () => {
  // 旧态：prod 前遗留计数 7（若不清=同链首轮即达 8 熔断早发）
  seedFlag({ flag: 'prod' });
  seedState({ round_count: 4, test_consecutive_rounds: 7 });
  const io = makeIo(root, makeRunner([]).runner);
  const st = readRunnerState(io);
  setFlag(io, 'test', 'CEO令:e2', st);              // E2 真路径（带 st）
  assert.strictEqual(readRunnerState(io).test_consecutive_rounds, 0);   // 即清+持久化
  const { runner: runner2 } = makeRunner([{ verdict: 'continue' }]);
  const out = await runLoop(makeIo(root, runner2), { params: { run_id: 'a3b' } });
  assert.strictEqual(out.exit?.kind, 'fuse');
  assert.strictEqual(out.rounds_run, 8);            // 自 0 起满 8 新轮（非继承 7→1 轮）
  const st2 = readRunnerState(makeIo(root, runner2));
  assert.strictEqual(st2.test_consecutive_rounds, 8);
  assert.strictEqual(st2.round_count, 12);          // 4+8 累计
});

test('A 件 round_count 累计语义：debug 轮亦累计·连续计数不动', async () => {
  seedFlag({ flag: 'debug', authority_ref: 'CEO令:x' });
  seedState({ round_count: 10, test_consecutive_rounds: 0 });
  seedRuling('continue', 'a4');                     // 首轮 continue 完成→计数；次轮裁决已消费→absent 挂起
  const { runner } = makeRunner([{ verdict: 'continue' }, { verdict: 'continue' }]);
  await runLoop(makeIo(root, runner), { params: { run_id: 'a4' } });
  const st = readRunnerState(makeIo(root, runner));
  assert.strictEqual(st.round_count, 11);           // debug 轮累计（terminate 轮不计数=既有语义）
  assert.strictEqual(st.test_consecutive_rounds, 0);// 非 test 不涨
});

test('DP-038/T4 ①缺省=debug：无 flag.json → readFlag=debug（不再 test 直进）', () => {
  const io = makeIo(root, makeRunner([]).runner);
  assert.equal(readFlag(io).flag, 'debug');
});

test('DP-038/T4 ②初始化断言：ensureFlagInit 首轮显式写 debug·既有不覆', () => {
  const io = makeIo(root, makeRunner([]).runner);
  ensureFlagInit(io);
  const fp = path.join(root, 'state', 'flag.json');
  const vol = JSON.parse(readFileSync(fp, 'utf8'));
  assert.equal(vol.flag, 'debug');
  assert.match(String(vol.authority_ref), /DP-038/);
  seedFlag({ flag: 'test', authority_ref: 'CEO令:keep' });
  ensureFlagInit(io);
  assert.equal(JSON.parse(readFileSync(fp, 'utf8')).flag, 'test');
});

test('DP-038/T4 ③迁移兼容：旧 state 无 flag → 补 debug·state 不破', async () => {
  seedState({ round_count: 3 });
  seedRuling('terminate', 'migrate-t4');
  const { runner } = makeRunner([{ verdict: 'continue' }]);
  await runLoop(makeIo(root, runner), { params: { run_id: 'migrate-t4' } });
  const vol = JSON.parse(readFileSync(path.join(root, 'state', 'flag.json'), 'utf8'));
  assert.equal(vol.flag, 'debug');
  assert.equal(readRunnerState(makeIo(root, runner)).round_count, 3);
});

describe('DP-030 ceo-ruling 三绑与一纸一轮', () => {
  it('旧件（无 run_id/round_count/signed_at）→absent 不认', async () => {
    seedFlag({ flag: 'debug', authority_ref: 'CEO令:x' });
    seedRuling('continue');                       // 旧形（无三绑）
    const { runner, calls } = makeRunner([{ verdict: 'continue' }]);
    const out = await runLoop(makeIo(root, runner), { params: { run_id: 'd30a' } });
    assert.strictEqual(out.exit, null);
    assert.strictEqual(calls.length, 1);
  });
  it('跨 run 件拒（run_id 不匹配本 run）→absent', async () => {
    seedFlag({ flag: 'debug', authority_ref: 'CEO令:x' });
    seedRuling('continue', 'other-run');
    const { runner } = makeRunner([{ verdict: 'continue' }]);
    const out = await runLoop(makeIo(root, runner), { params: { run_id: 'd30b' } });
    assert.strictEqual(out.exit, null);
  });
  it('signed_at 缺→absent（三绑不全）', async () => {
    seedFlag({ flag: 'debug', authority_ref: 'CEO令:x' });
    mkdirSync(path.join(root, 'state'), { recursive: true });
    writeFileSync(path.join(root, 'state', 'ceo-ruling.json'),
      JSON.stringify({ ruling: 'continue', run_id: 'd30c', round_count: 1 }), 'utf8');
    const { runner } = makeRunner([{ verdict: 'continue' }]);
    const out = await runLoop(makeIo(root, runner), { params: { run_id: 'd30c' } });
    assert.strictEqual(out.exit, null);
  });
  it('terminate 三绑齐→terminated（failed exit）·一纸不重复消费面由 continue 案覆盖', async () => {
    seedFlag({ flag: 'debug', authority_ref: 'CEO令:x' });
    seedRuling('terminate', 'd30d');
    const { runner } = makeRunner([{ verdict: 'continue' }]);
    const out = await runLoop(makeIo(root, runner), { params: { run_id: 'd30d' } });
    assert.strictEqual(out.exit?.kind, 'failed');
    assert.match(out.exit?.detail ?? '', /terminate/);
  });
});
describe('F-3 程序自动边唯一性', () => {
  it('F-3a 非 EXIT 轮零程序写 flag 面·EXIT 轮=唯一写面', async () => {
    seedFlag({ flag: 'test' });   // DP-038：显式 test 态（缺省改 debug）
    const { runner } = makeRunner([{ verdict: 'continue' }, { verdict: 'loop_exit', run_dir: 'rd-u1' }]);
    const io = makeIo(root, runner);
    await runLoop(io, { params: { run_id: 'u0' } });   // 全程跑毕收束
    // 全程唯一 flag 写=EXIT 轮一笔（轮 1 continue 零写·flag.json 若存在只可能来自 EXIT）
    const vol = readFlagVol();
    assert.strictEqual(vol.flag, 'prod');
    assert.strictEqual(vol.authority_ref, 'auto:s7:S7-test-to-prod');   // b 修后应用点形
    assert.strictEqual(vol.switched_at, NOW);
  });
  it(`F-3b EXIT_GATE 值面=${EXIT_GATE}（唯一程序边线值定谳）`, () => {
    assert.strictEqual(EXIT_GATE, 95);               // ≥95 含边界·D1 §一定谳值
    assert.strictEqual(FUSE_MAX_ROUNDS, 8);          // ①护栏值面同验
  });
});

// ── F-4 prod 直走形（不入 while 体·点火面拦截） ────────────────────────

describe('F-4 prod 直走形', () => {
  it('F-4a flag=prod→runLoop 拒入（throw）·chainRunner 零调用（引擎零点火=Skill 尾零 spawn 本层语义）', async () => {
    seedFlag({ flag: 'prod', authority_ref: 'CEO令:p1' });
    const { runner, calls } = makeRunner([{ verdict: 'continue' }]);
    await assert.rejects(
      () => runLoop(makeIo(root, runner), { params: { run_id: 'p1' } }),
      /prod 不入 loop/,
    );
    assert.strictEqual(calls.length, 0);
  });
});

// ── 段级重跑前置真值断言（resume 边·D1 §六A） ─────────────────────────

describe('R resume 续跑边', () => {
  it('R-1 resume_stage=7→每轮 chainRunner 收 resumeStage=7（恒定传递照铸形）', async () => {
    seedFlag({ flag: 'test' });   // DP-038：显式 test 态
    seedState({ resume_stage: 7 });
    const { runner, calls } = makeRunner([{ verdict: 'continue' }, { verdict: 'loop_exit' }]);
    await runLoop(makeIo(root, runner), { params: { run_id: 'r1' } });
    assert.strictEqual(calls.length, 2);
    assert.strictEqual(calls[0].resumeStage, 7);
    assert.strictEqual(calls[1].resumeStage, 7);
  });
  it('R-2 resume_stage=null→收 null（零续跑形）', async () => {
    const { runner, calls } = makeRunner([{ verdict: 'loop_exit' }]);
    await runLoop(makeIo(root, runner), { params: { run_id: 'r2' } });
    assert.strictEqual(calls[0].resumeStage, null);
  });
  it('R-3 缺省 runner-state（零文件）→resume_stage=null+round_count=0', async () => {
    const { runner, calls } = makeRunner([{ verdict: 'loop_exit' }]);
    const out = await runLoop(makeIo(root, runner), { params: { run_id: 'r3' } });
    assert.strictEqual(calls[0].resumeStage, null);
    assert.strictEqual(out.final_state.round_count, 0);
  });
});

// ── 款三 fail-closed（段报错停·notice-223） ───────────────────────────

describe('FC 款三 fail-closed', () => {
  it('FC-1 run.failed→exit=failed·err 白名单冒泡·round_count 零增·FUSE 零误触', async () => {
    const { runner, calls } = makeRunner([{ ok: false, err: '段N报错:close 落卷缺失' }, { verdict: 'continue' }]);
    const out = await runLoop(makeIo(root, runner), { params: { run_id: 'fc1' } });
    assert.strictEqual(out.exit?.kind, 'failed');
    assert.match(out.exit?.detail ?? '', /段N报错:close 落卷缺失/);
    assert.strictEqual(out.rounds_run, 0);
    assert.strictEqual(calls.length, 1);             // 停机零二次迭代
    assert.strictEqual(readRunnerState(makeIo(root, runner)).round_count, 0);
    assert.strictEqual(readRunnerState(makeIo(root, runner)).fuse_marker, undefined);
  });
});

// ── 点火/裁决 IO 断言（D1 §三·事件源 IO 面） ──────────────────────────

describe('IO 点火/裁决面', () => {
  it('IO-1 点火 params 消费=首轮收 ignite.params 原值', async () => {
    const { runner, calls } = makeRunner([{ verdict: 'loop_exit' }]);
    await runLoop(makeIo(root, runner), { params: { run_id: 'ig-9', week: 'W47' } });
    assert.strictEqual(calls[0].params.run_id, 'ig-9');
    assert.strictEqual(calls[0].params.week, 'W47');
  });
  it('IO-2 自主迭代推进=nextRoundParams（round+1·round_count 随轮·非队列接力）', async () => {
    seedFlag({ flag: 'test' });   // DP-038：显式 test 态
    const { runner, calls } = makeRunner([{ verdict: 'continue' }, { verdict: 'loop_exit' }]);
    await runLoop(makeIo(root, runner), { params: { run_id: 'io2' } });   // round 缺省→0+1=1
    assert.strictEqual(calls[1].params.round, 1);
    assert.strictEqual(calls[1].params.round_count, 1);
  });
  it('IO-3 裁决事件源=ceo-ruling.json 卷面消费·非法 ruling 值→absent（fail-closed）', async () => {
    seedFlag({ flag: 'debug', authority_ref: 'CEO令:x' });
    seedRuling('maybe', 'io3');
    const { runner } = makeRunner([{ verdict: 'continue' }]);
    const out = await runLoop(makeIo(root, runner), { params: { run_id: 'io3' } });
    assert.strictEqual(out.exit, null);              // 非法值=absent 挂起·不误推进
  });
});

// ── D6 gate 接线（起跑前置检查位·勘面卷 §七.2） ───────────────────────

describe('G D6 gate 接线', () => {
  it('G-1 gate=blocked→起跑门闭 fail-closed（chainRunner 零调用·unmet 明细冒泡）', async () => {
    const { runner, calls } = makeRunner([{ verdict: 'continue' }]);
    const probe = (): ActivationVerdict => ({ ok: false, gate: 'blocked', unmet: ['A2 白盒面零新增红'] });
    const out = await runLoop(makeIo(root, runner, probe), { params: { run_id: 'g1' } });
    assert.strictEqual(out.exit?.kind, 'failed');
    assert.match(out.exit?.detail ?? '', /activation gate blocked/);
    assert.match(out.exit?.detail ?? '', /A2 白盒面零新增红/);
    assert.strictEqual(calls.length, 0);
    assert.strictEqual(out.rounds_run, 0);
  });
  it('G-2 gate=ready→正常入轮', async () => {
    const { runner, calls } = makeRunner([{ verdict: 'loop_exit' }]);
    const probe = (): ActivationVerdict => ({ ok: true, gate: 'ready', unmet: [] });
    const out = await runLoop(makeIo(root, runner, probe), { params: { run_id: 'g2' } });
    assert.strictEqual(out.exit?.kind, 'prod');
    assert.strictEqual(calls.length, 1);
  });
});

// ── 节 3·first_round_pending 停点消费（勘面卷 §三.4 执行面·preflight 节 3 令面） ──
// 施工正身注：消费面=D1 v3-final 零载·正形源=勘面卷 §三.4 CTO 定谳（语义面=D6 件输出面·
//   执行面=runner 消费接线 loop 体域）+preflight 节 3——照定谳形施工·如实注。

function gateReady(over: Partial<ActivationVerdict> = {}): ActivationVerdict {
  return { ok: true, gate: 'ready', unmet: [], ...over };
}

describe('FR first_round_pending 停点消费', () => {
  it('FR-1 首轮毕 stop→exit kind=first_round_pending（停面候 CEO·round_count 零推进）', async () => {
    const probe = (): ActivationVerdict => gateReady({ first_round_pending: { state: 'stop' } });
    const { runner, calls } = makeRunner([{ verdict: 'continue' }, { verdict: 'continue' }]);
    const out = await runLoop(makeIo(root, runner, probe), { params: { run_id: 'fr1' } });
    assert.strictEqual(out.exit?.kind, 'first_round_pending');
    assert.match(out.exit?.detail ?? '', /停面候 CEO/);            // 停面态声明入链
    assert.strictEqual(out.rounds_run, 0);                        // 停点轮未完成迭代（照铸形）
    assert.strictEqual(readRunnerState(makeIo(root, runner)).round_count, 0);  // 停面零推进
    assert.strictEqual(calls.length, 1);                          // 首轮毕即停·零二次迭代
  });
  it('FR-2 released+ref 在→放行续轮（放行一次非逐轮·第二轮零复查）', async () => {
    seedFlag({ flag: 'test' });   // DP-038：显式 test 态（缺省改 debug）
    const probe = (): ActivationVerdict => gateReady({ first_round_pending: { state: 'released', authority_ref: 'CEO令:fr2' } });
    const { runner, calls } = makeRunner([{ verdict: 'continue' }, { verdict: 'loop_exit' }]);
    const out = await runLoop(makeIo(root, runner, probe), { params: { run_id: 'fr2' } });
    assert.strictEqual(out.exit?.kind, 'prod');                   // 放行→第二轮正常走完
    assert.strictEqual(calls.length, 2);
  });
  it('FR-3 state=released 但 ref 缺→拒绝 fail-closed（停面零放行·令面非时面）', async () => {
    const probe = (): ActivationVerdict => gateReady({ first_round_pending: { state: 'released' } });
    const { runner, calls } = makeRunner([{ verdict: 'continue' }]);
    const out = await runLoop(makeIo(root, runner, probe), { params: { run_id: 'fr3' } });
    assert.strictEqual(out.exit?.kind, 'first_round_pending');
    assert.match(out.exit?.detail ?? '', /authority_ref=缺/);
    assert.strictEqual(out.rounds_run, 0);
    assert.strictEqual(calls.length, 1);
  });
  it('FR-4 ref 空白串=同缺（trim 面 fail-closed）', async () => {
    const probe = (): ActivationVerdict => gateReady({ first_round_pending: { state: 'released', authority_ref: '   ' } });
    const { runner } = makeRunner([{ verdict: 'continue' }]);
    const out = await runLoop(makeIo(root, runner, probe), { params: { run_id: 'fr4' } });
    assert.strictEqual(out.exit?.kind, 'first_round_pending');
    assert.strictEqual(out.rounds_run, 0);
  });
  it('FR-5 state 非法值→fail-closed 停面（零放行）', async () => {
    const probe = (): ActivationVerdict => gateReady({ first_round_pending: { state: 'unknown' as 'stop' } });
    const { runner } = makeRunner([{ verdict: 'continue' }]);
    const out = await runLoop(makeIo(root, runner, probe), { params: { run_id: 'fr5' } });
    assert.strictEqual(out.exit?.kind, 'first_round_pending');
    assert.match(out.exit?.detail ?? '', /state=unknown/);
    assert.strictEqual(out.rounds_run, 0);
  });
  it('FR-6 first_round_pending 缺省/null→零停点直进', async () => {
    const probe = (): ActivationVerdict => gateReady({ first_round_pending: null });
    const { runner, calls } = makeRunner([{ verdict: 'loop_exit' }]);
    const out = await runLoop(makeIo(root, runner, probe), { params: { run_id: 'fr6' } });
    assert.strictEqual(out.exit?.kind, 'prod');
    assert.strictEqual(calls.length, 1);
  });
  it('FR-7 呈报载荷出链=白名单投影（plain_line 入 detail·brief 其他键零 dump——D-46）', async () => {
    const probe = (): ActivationVerdict => gateReady({
      first_round_pending: { state: 'stop', brief: { plain_line: '大白话：首轮毕停点候放行', other_key: { nested: 'payload' } } },
    });
    const { runner } = makeRunner([{ verdict: 'continue' }]);
    const out = await runLoop(makeIo(root, runner, probe), { params: { run_id: 'fr7' } });
    assert.match(out.exit?.detail ?? '', /大白话：首轮毕停点候放行/);
    assert.ok(!(out.exit?.detail ?? '').includes('other_key'));    // 零原始 brief dump
    assert.ok(!(out.exit?.detail ?? '').includes('nested'));
  });
});

describe('GW gate 喂入接线（A1-A4 采集位=调用面·runner 只透传零判读）', () => {
  it('GW-1 ignite.checks 透传 probe', async () => {
    let seen: Record<string, unknown> | null = null;
    const probe = (checks: Record<string, unknown>): ActivationVerdict => { seen = checks; return gateReady(); };
    const { runner } = makeRunner([{ verdict: 'loop_exit' }]);
    await runLoop(makeIo(root, runner, probe), { params: { run_id: 'gw1' }, checks: { A1: '白盒零新增红', A4: true } });
    assert.deepStrictEqual(seen, { A1: '白盒零新增红', A4: true });
  });
  it('GW-2 checks 缺省→probe 收空对象（零喂入缺省形）', async () => {
    let seen: Record<string, unknown> | null = null;
    const probe = (checks: Record<string, unknown>): ActivationVerdict => { seen = checks; return gateReady(); };
    const { runner } = makeRunner([{ verdict: 'loop_exit' }]);
    await runLoop(makeIo(root, runner, probe), { params: { run_id: 'gw2' } });
    assert.deepStrictEqual(seen, {});
  });
  it('GW-3 probe 全程只调一次（起跑前置位·非逐轮）', async () => {
    seedFlag({ flag: 'test' });   // DP-038：显式 test 态
    let n = 0;
    const probe = (): ActivationVerdict => { n += 1; return gateReady(); };
    const { runner, calls } = makeRunner([{ verdict: 'continue' }, { verdict: 'loop_exit' }]);
    await runLoop(makeIo(root, runner, probe), { params: { run_id: 'gw3' } });
    assert.strictEqual(n, 1);                                     // 两轮迭代·probe 仍一次
    assert.strictEqual(calls.length, 2);
  });
});

describe('RR resume 轮间指令面', () => {
  it('RR-1 RESUME_STAGE_RETRY 值面=7（D5 拟稿 schema 承·--resume-stage 7 形锚）', () => {
    assert.strictEqual(RESUME_STAGE_RETRY, 7);
  });
});

describe('GD 护栏随铸（D-46/D-47 白盒）', () => {
  it('GD-1 exit detail 全四支零时刻嵌值（D-47 件内零推算·构造面零时戳拼接）', async () => {
    // prod 支（先行·后支各自重置 flag——同 root 四支串行防状态污染）
    const p1 = makeRunner([{ verdict: 'loop_exit', run_dir: 'gd-p' }]);
    const o1 = await runLoop(makeIo(root, p1.runner), { params: { run_id: 'gd1' } });
    assert.ok(!(o1.exit?.detail ?? '').includes(NOW));
    // fuse 支
    seedFlag({ flag: 'test' });
    seedState({ round_count: 8 });
    const p2 = makeRunner([{ verdict: 'continue' }]);
    const o2 = await runLoop(makeIo(root, p2.runner), { params: { run_id: 'gd1' } });
    assert.strictEqual(o2.exit?.kind, 'fuse');
    assert.ok(!(o2.exit?.detail ?? '').includes(NOW));
    // failed 支
    seedFlag({ flag: 'test' });
    seedState({ round_count: 0 });
    const p3 = makeRunner([{ ok: false, err: 'gd 段错' }]);
    const o3 = await runLoop(makeIo(root, p3.runner), { params: { run_id: 'gd1' } });
    assert.strictEqual(o3.exit?.kind, 'failed');
    assert.ok(!(o3.exit?.detail ?? '').includes(NOW));
    // first_round_pending 支
    seedFlag({ flag: 'test' });
    seedState({ round_count: 0 });
    const p4 = makeRunner([{ verdict: 'continue' }]);
    const probe = (): ActivationVerdict => gateReady({ first_round_pending: { state: 'stop' } });
    const o4 = await runLoop(makeIo(root, p4.runner, probe), { params: { run_id: 'gd1' } });
    assert.strictEqual(o4.exit?.kind, 'first_round_pending');
    assert.ok(!(o4.exit?.detail ?? '').includes(NOW));
  });
  it('GD-2 停面零密值落卷（final_state 白名单域·卷面零 brief 承载——D-46）', async () => {
    const probe = (): ActivationVerdict => gateReady({
      first_round_pending: { state: 'stop', brief: { plain_line: 'x', raw_payload: { k: 'v' } } },
    });
    const { runner } = makeRunner([{ verdict: 'continue' }]);
    const out = await runLoop(makeIo(root, runner, probe), { params: { run_id: 'gd2' } });
    // 停面零写卷（final_state 只在 outcome 返回面·零文件=零密值落盘正形——照铸形）
    assert.strictEqual(existsSync(path.join(root, 'state', 'runner-state.json')), false);
    const keys = Object.keys(out.final_state);
    // DP-009 #16：run_id 入白名单（非密值·派工锚·CTO e9fb4dddc §二关联行）——余键仍零承载
    // A 件：test_consecutive_rounds 入白名单（非密值·FUSE 判据域）
    assert.ok(keys.every((k) => ['round_count', 'resume_stage', 'fuse_marker', 'run_id', 'test_consecutive_rounds'].includes(k)));  // 白名单域外零承载
    assert.strictEqual('brief' in out.final_state, false);        // 呈报载荷走 exit detail 投影面零入 state
  });
});

test('P4 挂载 choreography（CTO 裁第三形）：批准后挂树复制形/幂等/无 ref=no-op/树规范周目录', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'rr-mnt-'));
  const tmv = mkdtempSync(path.join(tmpdir(), 'rr-tmv-'));
  const runDir = mkdtempSync(path.join(tmpdir(), 'rr-rd-'));
  try {
    const io = makeIo(root, makeRunner([]), undefined);
    const st: any = { round_count: 1 };
    const params = { run_id: 'm1', runDir, tmvRoot: tmv, fromWeek: '2026-W47', toWeek: '2026-W47' };   // R3：挂载/staging 取 toWeek 长格式
    // no-op：无 pending ref
    await tryCharterMount(io, st, params);
    assert.equal(st.charter_approval, undefined);
    // 挂载：有 ref（复制形+周目录）——charter=签批后形态（批准块+规范化指纹·段三过门才暴露）
    const charter = path.join(runDir, 'charter-x.json');
    const { charterGateCheck, fingerprintBytes } = await import('../../src/fade001/charter_fingerprint.ts');
    const baseDoc = { k: 1, cao_approval: { approved: true, approver: 'CAO', approved_at: 't', commit: '', content_sha256_16: '' } };
    const fp = fingerprintBytes(Buffer.from(JSON.stringify(baseDoc, null, 2) + '\n', 'utf8'))[0];
    baseDoc.cao_approval.content_sha256_16 = fp;
    writeFileSync(charter, JSON.stringify(baseDoc, null, 2) + '\n', 'utf8');
    assert.equal(charterGateCheck(readFileSync(charter)).code, 'PASS', 'fixture 自证=过门形态');
    st.pending_charter_ref = charter;
    // R5（CTO 施工单）：消费方在位断言——造 cogDir+charter_pickup.py（不存在=不挂是设计）
    const cogDir = mkdtempSync(path.join(tmpdir(), 'rr-cog-'));
    writeFileSync(path.join(cogDir, 'charter_pickup.py'), '');
    const _oldCog = process.env.TRICO_COGNITION_DIR;
    process.env.TRICO_COGNITION_DIR = cogDir;
    st.charter_approval = 'CEO';  // 待批态
    const mErrs: string[] = [];
    const oErr = console.error;
    console.error = (...a: unknown[]) => { mErrs.push(a.map(String).join(' ')); };
    try { await tryCharterMount(io, st, params); } finally { console.error = oErr; }
    if (mErrs.length) console.log('MOUNT-ERR:', mErrs.join(' | '));
    assert.equal(st.charter_approval, 'APPROVED_CEO');
    const treesDir = path.join(tmv, 'docs', 'workflow', 'operating-records', '2026-W47', 'trees');
    assert.ok(readdirSync(treesDir).some((d) => d.startsWith('fade001-evolve-')), '树规范周目录挂载');
    // 幂等
    const before = st.charter_approval;
    await tryCharterMount(io, st, params);
    assert.equal(st.charter_approval, before);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(tmv, { recursive: true, force: true });
    rmSync(runDir, { recursive: true, force: true });
  }
});

test('P4 接线件 hook 三态：no-op（无 opinions）/fail-closed（坏 opinions 不写 pending）/成功（写 ref+CEO approval）', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'rr-hook-'));
  try {
    const io = makeIo(root, makeRunner([]), undefined);
    const st: any = { round_count: 1 };
    // 1) no-op
    await tryCharterHook(io, st, { run_id: 'h1', runDir: root });
    assert.equal(st.pending_charter_ref, undefined);
    // 2) fail-closed（坏卷）
    writeFileSync(path.join(root, 'opinions.json'), '{}');
    const errs: string[] = [];
    const origErr = console.error;
    console.error = (...a: unknown[]) => { errs.push(a.map(String).join(' ')); };
    try { await tryCharterHook(io, st, { run_id: 'h1', runDir: root }); } finally { console.error = origErr; }
    assert.equal(st.pending_charter_ref, undefined);
    assert.ok(errs.some((l) => l.includes('charter-hook')), 'fail-closed 如实留痕');
    // 3) 成功（合法五字段卷）
    writeFileSync(path.join(root, 'opinions.json'), JSON.stringify({
      schema_version: '1.0.0', run_id: 'h1',
      opinions: [{ opinion_id: 'op1', title: 't', target: 'a.ts', change: 'c', verify: 'v', rollback: 'r', owner_seat: 'cos' }],   // T1② 六字段
      cao_approval: { approved: true, approver: 'CAO', commit: '' },   // CAO 门（v1.0.1·唯一判据 approved）
    }));
    await tryCharterHook(io, st, { run_id: 'h1', runDir: root });
    assert.ok(typeof st.pending_charter_ref === 'string' && st.pending_charter_ref.length > 0);
    assert.equal(st.charter_approval, 'CEO');
    assert.ok(existsSync(st.pending_charter_ref));
    // 4) 幂等：再调不重复
    const first = st.pending_charter_ref;
    await tryCharterHook(io, st, { run_id: 'h1', runDir: root });
    assert.equal(st.pending_charter_ref, first);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('P4 六边状态机：E1 prod<=95→test / E2 test 8轮>95→debug / E5 test>95→prod / E3 debug+融合→test / 批准权 CEO|COS', () => {
  // DP-027 ⓐ：双信号（E1/E2/E5 需 avgA+avgB 双达标；单 side=无信号）
  assert.equal(nextFlagEdge('prod', { avgA: 90, avgB: 93 })?.edge, 'E1_prod_low');
  assert.equal(nextFlagEdge('prod', { avgA: 90 }), null);                      // 缺 side=无信号
  assert.equal(nextFlagEdge('prod', { average: 90 }), null);                   // 单 side aggregate.average 已废止
  assert.equal(nextFlagEdge('prod', { avgA: 96, avgB: 97 }), null);
  assert.equal(nextFlagEdge('test', { avgA: 90, avgB: 91, roundsSinceFlag: 8 })?.edge, 'E2_test_stuck');  // 双低 8 轮
  assert.equal(nextFlagEdge('test', { avgA: 90, avgB: 96, roundsSinceFlag: 8 }), null);  // 单低=不 stuck（双达标）
  assert.equal(nextFlagEdge('test', { avgA: 90, avgB: 90, roundsSinceFlag: 3 }), null);  // 未到 8 轮
  assert.equal(nextFlagEdge('test', { avgA: 96, avgB: 97 })?.edge, 'E5_test_high');
  const e3 = nextFlagEdge('debug', { opinionsFused: true });
  assert.equal(e3?.edge, 'E3_debug_back');
  assert.equal(flagApprovalOwner(e3!), 'CEO');
  assert.equal(flagApprovalOwner(nextFlagEdge('test', { avgA: 96, avgB: 97 })!), 'COS');
});


function tcRec(_root: string): string {
  return mkdtempSync(path.join(tmpdir(), 'dp014g-rd-'));
}



test('DP-021 grade 单源：computeJointGrade 门槛 A>95 && B>95（CTO 12-06 裁·边界 95=不达）', () => {
  const pass = computeJointGrade({ seat_means: { a: 96, b: 97 } });
  assert.deepEqual(pass, { a: 96, b: 97, bothPass: true });
  const boundary = computeJointGrade({ seat_means: { a: 95, b: 96 } });
  assert.equal(boundary.bothPass, false);
  const fromFaces = computeJointGrade({ faces: {
    s1: { dimensions: [{ object: 'a', score: 95 }, { object: 'b', score: 96 }] },
    s2: { dimensions: [{ object: 'a', score: 97 }, { object: 'b', score: 96 }] },   // CTO 12-06 门槛 95：b 均值 96
  } });
  assert.equal(fromFaces.bothPass, true);
  assert.equal(fromFaces.a, 96);
  assert.equal(fromFaces.b, 96);
});


test('v8 item13：hook 传 --review-mode（prod→lite/debug→full）+ consumption_ratio 回填', async () => {
  const tcRoot = mkdtempSync(path.join(tmpdir(), 'i13-tc-'));
  const cogDir = path.join(tcRoot, 'runtime', 'cognition');
  mkdirSync(cogDir, { recursive: true });
  const rd = mkdtempSync(path.join(tmpdir(), 'i13-rd-'));
  const argvFile = path.join(rd, 'spawn-argv.txt');
  const pyStub = [
    'import json, sys, os',
    `open(r"${argvFile}", "w").write(" ".join(sys.argv))`,
    `open(r"${path.join(rd, 'joint-review.json')}", "w").write(json.dumps({"seat_means": {"a": 96.0, "b": 96.0}   , "review_mode": "lite", "opinions_total": 4}))`,
    'sys.exit(0)',
    '',
  ].join(String.fromCharCode(10));
  writeFileSync(path.join(cogDir, 'loop_joint_review_spawn.py'), pyStub, 'utf8');
  const oldEnv = { cog: process.env.TRICO_COGNITION_DIR, py: process.env.FADE_PYTHON, jr: process.env.LOOP_JOINT_REVIEW, lite: process.env.LOOP_JOINT_REVIEW_LITE };
  process.env.TRICO_COGNITION_DIR = cogDir;
  process.env.FADE_PYTHON = process.platform === 'win32' ? 'python' : 'python3';
  delete process.env.LOOP_JOINT_REVIEW; delete process.env.LOOP_JOINT_REVIEW_LITE;
  try {
    seedFlag({ flag: 'prod' });
    const { runner } = makeRunner([{ verdict: 'continue' }]);
    const st: RunnerState = { round_count: 0, resume_stage: null };
    await runJointReviewHook(makeIo(root, runner), st, { runDir: rd, run_id: 'i13' } as never);
    const argvStr = readFileSync(argvFile, 'utf8');
    assert.match(argvStr, /--review-mode lite/);
    const jr = JSON.parse(readFileSync(path.join(rd, 'joint-review.json'), 'utf8'));
    assert.equal(jr.review_mode, 'lite');
    assert.equal(jr.consumption_ratio, 0);   // 无 charter items/4 条意见=0（不臆造）
    seedFlag({ flag: 'debug' });
    await runJointReviewHook(makeIo(root, runner), st, { runDir: rd, run_id: 'i13b' } as never);
    assert.match(readFileSync(argvFile, 'utf8'), /--review-mode full/);
  } finally {
    if (oldEnv.cog === undefined) delete process.env.TRICO_COGNITION_DIR; else process.env.TRICO_COGNITION_DIR = oldEnv.cog;
    if (oldEnv.py === undefined) delete process.env.FADE_PYTHON; else process.env.FADE_PYTHON = oldEnv.py;
    if (oldEnv.jr !== undefined) process.env.LOOP_JOINT_REVIEW = oldEnv.jr;
    if (oldEnv.lite !== undefined) process.env.LOOP_JOINT_REVIEW_LITE = oldEnv.lite;
  }
});

test('DP-021 达标轮：charter skip 留痕（charter-skip.json·pending 零写）', async () => {
  const tcRoot = mkdtempSync(path.join(tmpdir(), 'dp021-tc-'));
  const cogDir = path.join(tcRoot, 'runtime', 'cognition');
  mkdirSync(cogDir, { recursive: true });
  const rd = mkdtempSync(path.join(tmpdir(), 'dp021-rd-'));
  // stub 联审脚本：rc=0 且写 joint-review.json（both pass）
  const pyStub = [
    'import json, sys, os',
    `open(r"${path.join(rd, 'joint-review.json')}", "w").write(json.dumps({"seat_means": {"a": 96.0, "b": 96.0}   }))`,
    'sys.exit(0)',
    '',
  ].join(String.fromCharCode(10));
  writeFileSync(path.join(cogDir, 'loop_joint_review_spawn.py'), pyStub, 'utf8');
  const root = mkdtempSync(path.join(tmpdir(), 'dp021-q-'));
  const oldEnv = { cog: process.env.TRICO_COGNITION_DIR, py: process.env.FADE_PYTHON, jr: process.env.LOOP_JOINT_REVIEW };
  process.env.TRICO_COGNITION_DIR = cogDir;
  process.env.FADE_PYTHON = process.platform === 'win32' ? 'python' : 'python3';
  delete process.env.LOOP_JOINT_REVIEW;
  try {
    const { runner } = makeRunner([{ verdict: 'continue' }]);
    const st: RunnerState = { round_count: 0, resume_stage: null };
    const res = await runJointReviewHook(makeIo(root, runner), st, { runDir: rd, run_id: 'dp021' } as never) as { charter: string };
    assert.equal(res.charter, 'skipped');
    assert.equal(st.pending_charter_ref, undefined);                       // pending 零写
    assert.equal(existsSync(path.join(rd, 'charter-skip.json')), true);    // 留痕
  } finally {
    if (oldEnv.cog === undefined) delete process.env.TRICO_COGNITION_DIR; else process.env.TRICO_COGNITION_DIR = oldEnv.cog;
    if (oldEnv.py === undefined) delete process.env.FADE_PYTHON; else process.env.FADE_PYTHON = oldEnv.py;
    if (oldEnv.jr !== undefined) process.env.LOOP_JOINT_REVIEW = oldEnv.jr;
  }
});

test('DP-021 未达标轮：走 charter 生成链（attempted 且无 skip 文件）', async () => {
  const tcRoot = mkdtempSync(path.join(tmpdir(), 'dp021b-tc-'));
  const cogDir = path.join(tcRoot, 'runtime', 'cognition');
  mkdirSync(cogDir, { recursive: true });
  const rd = mkdtempSync(path.join(tmpdir(), 'dp021b-rd-'));
  const pyStub = [
    'import json, sys',
    `open(r"${path.join(rd, 'joint-review.json')}", "w").write(json.dumps({"seat_means": {"a": 50.0, "b": 60.0}}))`,
    'sys.exit(0)',
    '',
  ].join(String.fromCharCode(10));
  writeFileSync(path.join(cogDir, 'loop_joint_review_spawn.py'), pyStub, 'utf8');
  const root = mkdtempSync(path.join(tmpdir(), 'dp021b-q-'));
  const oldEnv = { cog: process.env.TRICO_COGNITION_DIR, py: process.env.FADE_PYTHON, jr: process.env.LOOP_JOINT_REVIEW };
  process.env.TRICO_COGNITION_DIR = cogDir;
  process.env.FADE_PYTHON = process.platform === 'win32' ? 'python' : 'python3';
  delete process.env.LOOP_JOINT_REVIEW;
  try {
    const { runner } = makeRunner([{ verdict: 'continue' }]);
    const st: RunnerState = { round_count: 0, resume_stage: null };
    const res = await runJointReviewHook(makeIo(root, runner), st, { runDir: rd, run_id: 'dp021b' } as never) as { charter: string };
    assert.equal(res.charter, 'attempted');
    assert.equal(existsSync(path.join(rd, 'charter-skip.json')), false);
  } finally {
    if (oldEnv.cog === undefined) delete process.env.TRICO_COGNITION_DIR; else process.env.TRICO_COGNITION_DIR = oldEnv.cog;
    if (oldEnv.py === undefined) delete process.env.FADE_PYTHON; else process.env.FADE_PYTHON = oldEnv.py;
    if (oldEnv.jr !== undefined) process.env.LOOP_JOINT_REVIEW = oldEnv.jr;
  }
});


test('DP-030 键名兼容：decision 键（preflight 形）亦被 awaitCeoRuling 接受', async () => {
  seedFlag({ flag: 'debug', authority_ref: 'CEO令:x' });
  mkdirSync(path.join(root, 'state'), { recursive: true });
  writeFileSync(path.join(root, 'state', 'ceo-ruling.json'),
    JSON.stringify({ decision: 'continue', run_id: 'k1', round_count: 1, signed_at: new Date().toISOString() }), 'utf8');
  const { runner, calls } = makeRunner([{ verdict: 'continue' }, { verdict: 'continue' }]);
  const out = await runLoop(makeIo(root, runner), { params: { run_id: 'k1' } });
  assert.strictEqual(calls.length, 2);            // 首轮放行（decision 键被读）
  assert.strictEqual(out.exit, null);             // 次轮一纸一轮→absent 挂起
});
test('DP-014 守卫双修三态：本 run pending 挡 / 他 run pending 不挡 / approved 放行', async () => {
  const mkStub = () => {
    const tcRoot = mkdtempSync(path.join(tmpdir(), 'dp014g-tc-'));
    const cogDir = path.join(tcRoot, 'runtime', 'cognition');
    mkdirSync(cogDir, { recursive: true });
    const marker = path.join(tcRoot, 'spawned.marker');
    const pyStub = [
      'import os, sys',
      `open(r"${marker}", "w").write("1")`,
      'sys.exit(3)',
      '',
    ].join(String.fromCharCode(10));
    writeFileSync(path.join(cogDir, 'loop_joint_review_spawn.py'), pyStub, 'utf8');
    return { tcRoot, cogDir, marker };
  };
  const old = { cog: process.env.TRICO_COGNITION_DIR, py: process.env.FADE_PYTHON, jr: process.env.LOOP_JOINT_REVIEW };
  process.env.FADE_PYTHON = process.platform === 'win32' ? 'python' : 'python3';
  delete process.env.LOOP_JOINT_REVIEW;
  try {
    const { runner } = makeRunner([{ verdict: 'continue' }]);
    // ① 本 run pending → 守卫短路（不 spawn）
    {
      const { cogDir, marker } = mkStub();
      process.env.TRICO_COGNITION_DIR = cogDir;
      const root = mkdtempSync(path.join(tmpdir(), 'dp014g-q1-'));
      const st = { round_count: 0, resume_stage: null, pending_charter_ref: '/x/charter.json', charter_run_id: 'r1' };
      await runJointReviewHook(makeIo(root, runner), st as never, { runDir: tcRec(root), run_id: 'r1' } as never);
      assert.equal(existsSync(marker), false);
    }
    // ② 他 run pending → 不挡（spawn 发生）
    {
      const { cogDir, marker } = mkStub();
      process.env.TRICO_COGNITION_DIR = cogDir;
      const root = mkdtempSync(path.join(tmpdir(), 'dp014g-q2-'));
      const st = { round_count: 0, resume_stage: null, pending_charter_ref: '/x/charter.json', charter_run_id: 'r0-old' };
      await runJointReviewHook(makeIo(root, runner), st as never, { runDir: tcRec(root), run_id: 'r2' } as never);
      assert.equal(existsSync(marker), true);
    }
    // ③ approved + 本 run pending → 放行（spawn 发生）
    {
      const { cogDir, marker } = mkStub();
      process.env.TRICO_COGNITION_DIR = cogDir;
      const root = mkdtempSync(path.join(tmpdir(), 'dp014g-q3-'));
      const st = { round_count: 0, resume_stage: null, pending_charter_ref: '/x/charter.json', charter_run_id: 'r3', charter_approval: 'APPROVED_CEO' };
      await runJointReviewHook(makeIo(root, runner), st as never, { runDir: tcRec(root), run_id: 'r3' } as never);
      assert.equal(existsSync(marker), true);
    }
  } finally {
    if (old.cog === undefined) delete process.env.TRICO_COGNITION_DIR; else process.env.TRICO_COGNITION_DIR = old.cog;
    if (old.py === undefined) delete process.env.FADE_PYTHON; else process.env.FADE_PYTHON = old.py;
    if (old.jr !== undefined) process.env.LOOP_JOINT_REVIEW = old.jr;
  }
});

test('DP-014 hook spawn env/cwd 自足：子进程 cwd=TC根·PYTHONPATH 含 TC根（stub 实读）', async () => {
  const tcRoot = mkdtempSync(path.join(tmpdir(), 'dp014-tc-'));
  const cogDir = path.join(tcRoot, 'runtime', 'cognition');
  mkdirSync(cogDir, { recursive: true });
  const probeOut = path.join(tcRoot, 'probe.json');
  // stub：回写 cwd+PYTHONPATH 后 rc=3（非零→钩 fail-closed 即返回·不触 tryCharterHook）
  const pyStub = [
    'import os, json, sys',
    `open(r"${probeOut}", "w").write(json.dumps({"cwd": os.getcwd(), "pp": os.environ.get("PYTHONPATH", "")}))`,
    'sys.exit(3)',
    '',
  ].join('\n');
  writeFileSync(path.join(cogDir, 'loop_joint_review_spawn.py'), pyStub, 'utf8');
  const root = mkdtempSync(path.join(tmpdir(), 'dp014-q-'));
  const rd = mkdtempSync(path.join(tmpdir(), 'dp014-rd-'));
  const old = { cog: process.env.TRICO_COGNITION_DIR, py: process.env.FADE_PYTHON, jr: process.env.LOOP_JOINT_REVIEW };
  process.env.TRICO_COGNITION_DIR = cogDir;
  process.env.FADE_PYTHON = process.platform === 'win32' ? 'python' : 'python3';
  delete process.env.LOOP_JOINT_REVIEW;
  try {
    const { runner } = makeRunner([{ verdict: 'continue' }]);
    const st = { round_count: 0, resume_stage: null };
    await runJointReviewHook(makeIo(root, runner), st, { runDir: rd, run_id: 'dp014' } as never);
    const probe = JSON.parse(readFileSync(probeOut, 'utf8'));
    assert.equal(probe.cwd, tcRoot);                       // cwd=TC 检出根
    assert.ok(String(probe.pp).split(path.delimiter).includes(tcRoot));  // PYTHONPATH 含 TC 根（append·不覆盖）
  } finally {
    if (old.cog === undefined) delete process.env.TRICO_COGNITION_DIR; else process.env.TRICO_COGNITION_DIR = old.cog;
    if (old.py === undefined) delete process.env.FADE_PYTHON; else process.env.FADE_PYTHON = old.py;
    if (old.jr !== undefined) process.env.LOOP_JOINT_REVIEW = old.jr;
  }
});

test('DP-C8 两轴分离：debug→test 真跑双>70（新门槛·负路径双<70 零转·拒因面）', async () => {
  const { nextStateTransition } = await import('../../src/fade001/round_runner.ts');
  // 正路径：真跑联审 A/B 双>70（预发布层「账面可信线」·新门槛 70/95 分档）
  const up = nextStateTransition('debug', { a: 71, b: 72 });
  assert.equal(up?.to, 'test'); assert.equal(up?.rule, 'S7-debug-to-test');
  // 负路径：双<=70 零转（拒因=未达线·非 mock 分依据面）
  assert.equal(nextStateTransition('debug', { a: 70, b: 71 }), null, '边界 70 不含（>70 严）');
  assert.equal(nextStateTransition('debug', { a: 50, b: 50 }), null, 'mock 参考分双 50 零转（CEO 红线：mock 分不作晋级依据）');
  assert.equal(nextStateTransition('debug', { a: 70, b: 40 }), null, '单侧未达=零转');
  // test→prod 双>95 照旧（两轴分离后运行态轴 prod 级不变）
  assert.equal(nextStateTransition('test', { a: 96, b: 96 })?.to, 'prod');
  assert.equal(nextStateTransition('test', { a: 95.5, b: 94 }) , null, 'prod 单侧未达');
});
test('§七 五案：迁移表四态 + 人工无卷违例', async () => {
  const { nextStateTransition, stateIntegrity } = await import('../../src/fade001/round_runner.ts');
  assert.deepEqual(nextStateTransition('debug', { a: 96, b: 96 }), {   // CEO 12-06 令：门槛 95
    from: 'debug', to: 'test', rule: 'S7-debug-to-test', basis: [96, 96] });
  assert.equal(nextStateTransition('test', { a: 95, b: 95 }), null);
  assert.equal(nextStateTransition('test', { a: 95.1, b: 95.1 })?.to, 'prod');
  assert.equal(nextStateTransition('prod', { a: 95, b: 94 })?.rule, 'S7-prod-to-test');
  assert.equal(nextStateTransition('prod', { a: 96, b: 96 }), null);
  // S7-ab 修（CTO 18:22 施工单②）：旧 failStreak 面规则废用→null；新规则直取 a/b 连续 N 轮
  assert.equal(nextStateTransition('test', { a: null, b: null, failStreak: 3 }), null);
  assert.equal(nextStateTransition('test', { a: null, b: null, failStreak: 2 }), null);
  assert.equal(nextStateTransition('test', { a: 45, b: 44, testNoHighStreak: 8, onlineQualified: true })?.rule, 'S7-test-to-debug-ab');
  assert.equal(nextStateTransition('test', { a: 45, b: 44, testNoHighStreak: 7, onlineQualified: true }), null);
  // N 落实形（CTO 21:47）：N=onlineQualified?8:2——未上线（false/缺）→2 轮即转；上线→8 轮
  assert.equal(nextStateTransition('test', { a: 45, b: 44, testNoHighStreak: 2, onlineQualified: false })?.rule, 'S7-test-to-debug-ab');
  assert.equal(nextStateTransition('test', { a: 45, b: 44, testNoHighStreak: 8, onlineQualified: true })?.ab_n, 8);
  assert.match(String(stateIntegrity({ flag_state: 'test' }, { flag: 'prod' })), /无卷变更/);
  assert.equal(stateIntegrity({ flag_state: 'test' }, { flag: 'test' }), null);
});

test('§七 集成：test 态联审 96/96 → flag 升 prod + journal state_transition', async () => {
  const tcRoot = mkdtempSync(path.join(tmpdir(), 's7-tc-'));
  const cogDir = path.join(tcRoot, 'runtime', 'cognition');
  mkdirSync(cogDir, { recursive: true });

  const rd = mkdtempSync(path.join(tmpdir(), 's7-rd-'));
  const pyStub = [
    'import json, sys',
    `open(r"${path.join(rd, 'joint-review.json')}", "w").write(json.dumps({"seat_means": {"a": 96.0, "b": 96.0}}))`,
    'sys.exit(0)',
    '',
  ].join(String.fromCharCode(10));
  writeFileSync(path.join(cogDir, 'loop_joint_review_spawn.py'), pyStub, 'utf8');
  const oldEnv = { cog: process.env.TRICO_COGNITION_DIR, py: process.env.FADE_PYTHON, jr: process.env.LOOP_JOINT_REVIEW };
  process.env.TRICO_COGNITION_DIR = cogDir;
  process.env.FADE_PYTHON = process.platform === 'win32' ? 'python' : 'python3';
  delete process.env.LOOP_JOINT_REVIEW;
  try {
    seedFlag({ flag: 'test' });
    const { runner } = makeRunner([{ verdict: 'continue' }]);
    // b 修后（CTO 18:22 施工单）：联审 96/96 在 test 态**只存 pending**·下轮起始应用——
    // runLoop 集成面验：轮1 pending（施工步可达）·轮2 应用→prod 退出
    const out = await runLoop(makeIo(root, runner), { params: { run_id: 's7', runDir: rd } } as never);
    assert.strictEqual(out.exit?.kind, 'prod');
    const flagVol = JSON.parse(readFileSync(path.join(root, 'state', 'flag.json'), 'utf8'));
    assert.equal(flagVol.flag, 'prod');
    const st2 = readRunnerState(makeIo(root, runner));
    assert.equal(st2.flag_state, 'prod');
    assert.equal(st2.pending_state_transition, null);   // 已消费
    const jp = path.join(rd, 'chain-journal.jsonl');
    const events = readFileSync(jp, 'utf8').trim().split(String.fromCharCode(10)).map((x) => JSON.parse(x));
    const pend = events.find((e) => e.event === 'state_transition_pending');
    assert.ok(pend, 'pending 留痕（轮1）');
    assert.equal(pend.from, 'test');
    assert.equal(pend.to, 'prod');
    assert.deepEqual(pend.basis, [96, 96]);
    const applied = events.find((e) => e.event === 'state_transition_applied');
    assert.ok(applied, 'applied 留痕（轮2 起始）');
    assert.equal(applied.rule, 'S7-test-to-prod');
  } finally {
    if (oldEnv.cog === undefined) delete process.env.TRICO_COGNITION_DIR; else process.env.TRICO_COGNITION_DIR = oldEnv.cog;
    if (oldEnv.py === undefined) delete process.env.FADE_PYTHON; else process.env.FADE_PYTHON = oldEnv.py;
    if (oldEnv.jr !== undefined) process.env.LOOP_JOINT_REVIEW = oldEnv.jr;
  }
});

// ── CAO 批门规范 v1.1（TC@1bc7098+e11f1e0·指纹唯一绑定·G0→G3 全序）──────────

const FP_LF = String.fromCharCode(10);
const FP_CR = String.fromCharCode(13);
const FP_BOM = String.fromCharCode(0xFEFF);
const FP_E = '"content_sha256_16": ""';

// 10 指纹向量（输入逐字节·taskcharter-fingerprint-vectors.md 对表）
const V_JSON = '{"task_id":"TC-20261127-001","authorization":{"scope":"construction"},"cao_approval":{"approved":true,"approver":"CAO","approved_at":"2026-11-27T22:42:00+08:00","commit":"","content_sha256_16":""},"verify":["x -> EXIT=0"]}';
const V05 = '{"task_id":"任务·二〇二六","note":"含 \\"引号\\" 与 \\\\ 反斜杠","cao_approval":{"approved":true,"commit":"","content_sha256_16":""}}';
const V07 = '{"note":"例 content_sha256_16: \\"AAAA\\"","cao_approval":{"approved":true,"commit":"","content_sha256_16":""}}';
const V08 = ['---', 'task_id: TC-20261127-001', 'form: inline', 'cao_approval:', '  approved: true', '  approver: CAO', '  commit: ""', '  content_sha256_16: ""', 'verify:', '  - "x -> EXIT=0"', '---', '', '# 任务书', '', '正文。'].join(FP_LF);
const V10 = V08.replace('正文。', '正文。例 content_sha256_16: "d"');

test('CAO v1.1 指纹 10 向量对表（期望 hex+等式组）', async () => {
  const { fingerprintBytes } = await import('../../src/fade001/round_runner.ts');
  const v02 = V_JSON.replace('"commit":""', '"commit":"0123456789abcd"').replace('"content_sha256_16":""', '"content_sha256_16":"0123456789abcdef"');
  const cases: Array<[string, Buffer, string]> = [
    ['V01', Buffer.from(V_JSON, 'utf8'), '490cc48e4f6b2d4b'],
    ['V02', Buffer.from(v02, 'utf8'), '490cc48e4f6b2d4b'],
    ['V03', Buffer.from(V_JSON, 'utf8'), '490cc48e4f6b2d4b'],
    ['V04', Buffer.from(FP_BOM + V_JSON, 'utf8'), '8a06be45d680813f'],
    ['V05', Buffer.from(V05, 'utf8'), '6176f7265754955f'],
    ['V06', Buffer.from([0xc8, 0xce, 0xce, 0xf1, 0xca, 0xe9]), '29d8e31bbe8b6e0c'],
    ['V07', Buffer.from(V07, 'utf8'), '83c38c47515c6c24'],
    ['V08', Buffer.from(V08 + FP_LF, 'utf8'), 'ec7a2f97f57ee7a3'],
    ['V09', Buffer.from((V08 + FP_LF).split(FP_LF).join(FP_CR + FP_LF), 'utf8'), 'ec7a2f97f57ee7a3'],
    ['V10', Buffer.from(V10 + FP_LF, 'utf8'), '29012c5d480e5beb'],
  ];
  for (const [id, buf, want] of cases) {
    const [hex, n] = fingerprintBytes(buf);
    assert.equal(hex, want, id + ' 指纹 ' + hex + ' != 期望 ' + want);
    assert.equal(n, id === 'V06' ? -1 : 2, id + ' n 期望 ' + (id === 'V06' ? -1 : 2));
  }
  // 等式组
  const f01 = fingerprintBytes(Buffer.from(V_JSON, 'utf8'))[0];
  assert.equal(fingerprintBytes(Buffer.from(v02, 'utf8'))[0], f01, 'V02=V01（两键值不影响）');
  assert.equal(fingerprintBytes(Buffer.from(V_JSON, 'utf8'))[0], f01, 'V03=V01（CRLF 归一）');
  assert.notEqual(fingerprintBytes(Buffer.from(FP_BOM + V_JSON, 'utf8'))[0], f01, 'V04!=V01（BOM 计入）');
  assert.equal(fingerprintBytes(Buffer.from((V08 + FP_LF).split(FP_LF).join(FP_CR + FP_LF), 'utf8'))[0], fingerprintBytes(Buffer.from(V08 + FP_LF, 'utf8'))[0], 'V09=V08');
  assert.notEqual(fingerprintBytes(Buffer.from(V10, 'utf8'))[0], fingerprintBytes(Buffer.from(V08, 'utf8'))[0], 'V10!=V08（块外同名键=内容）');
});

test('CAO v1.1 门回归 28 案移植（输入+期望拒因码逐案对表·TC@66fbd4f 终版）', async () => {
  const mod = await import('../../src/fade001/round_runner.ts');
  const charterGateCheck = mod.charterGateCheck;
  const mk = (o) => {
    o = o || {};
    const d = { task_id: 'T', authorization: { scope: 'construction' },
      cao_approval: { approved: o.approved === undefined ? true : o.approved, approver: 'CAO', approved_at: 't', commit: o.commit || '', content_sha256_16: '' } };
    if (o.note !== null && o.note !== undefined) d.note = o.note;
    return JSON.stringify(d, null, 1) + FP_LF;
  };
  const sigFn = (text) => {
    const f = mod.fingerprintBytes(Buffer.from(text, 'utf8'))[0];
    return text.replace(FP_E, '"content_sha256_16": "' + f + '"');
  };
  const malformed = (t) => {
    const a = t.split('"content_sha256_16": "')[1].slice(0, 16);
    return t.replace(a, 'ABCDEFGHIJKLMNO');
  };
  const mkNocommit = () => {                     // R-b：签时就没有 commit 键（信息字段可缺）
    const d = JSON.parse(mk());
    delete d.cao_approval.commit;
    return JSON.stringify(d, null, 1) + FP_LF;
  };
  const s_nc = sigFn(mkNocommit());
  const dSigned = sigFn(mk());
  const dDelCommit = (() => { const d = JSON.parse(dSigned); delete d.cao_approval.commit; return JSON.stringify(d, null, 1) + FP_LF; })();   // R-b2：签后删整键=内容变
  const s_nb = sigFn(mk());
  const s_b = sigFn(FP_BOM + mk());
  const cshaOf = (t) => t.split('"content_sha256_16": "')[1].slice(0, 16);
  // 28 案终版（TC@66fbd4f taskcharter-gate-regress.py 逐案移植）
  const CASES = [
    ['① 真签真指纹', sigFn(mk()), 'PASS'],
    ['② 指纹缺', mk(), 'FINGERPRINT_MISSING'],
    ['③ 内容改', sigFn(mk()).replace('"construction"', '"ignition"'), 'CONTENT_CHANGED'],
    ['④ commit 回填（信息字段·不判）', sigFn(mk({ commit: 'f'.repeat(40) })), 'PASS'],
    ['⑤ 解析失败', '{ not json', 'GATE_TOOL_FAIL'],
    ['⑤a 合法 UTF-8 但非 JSON 文本', Buffer.from('任务书', 'utf8').toString('latin1'), 'GATE_TOOL_FAIL'],
    ['⑤b 真非 UTF-8 字节（GBK）→ 解码失败', Buffer.from([0xd8, 0xde, 0xce, 0xf1, 0xca, 0xe9]), 'GATE_TOOL_FAIL'],   // 『任务书』GBK 字节
    ['⑤c 空文件', Buffer.alloc(0), 'GATE_TOOL_FAIL'],
    ['⑤d 顶层数组（合法 JSON 非对象）', '[1,2,3]', 'CAO_NOT_APPROVED'],
    ['G1-a 缺 cao_approval 块', '{"task_id":"T"}', 'CAO_NOT_APPROVED'],
    ['G1-b cao_approval 为字符串', '{"cao_approval":"yes"}', 'CAO_NOT_APPROVED'],
    ['G1-c cao_approval 为 null', '{"cao_approval":null}', 'CAO_NOT_APPROVED'],
    ['G1-d approved 键缺', '{"cao_approval":{"approver":"CAO"}}', 'CAO_NOT_APPROVED'],
    ['G1-e approved 为字符串 "true"（非布尔）', '{"cao_approval":{"approved":"true"}}', 'CAO_NOT_APPROVED'],
    ['⑦ CRLF 重检出', dSigned.split(FP_LF).join(FP_CR + FP_LF), 'PASS'],
    ['⑨ approved=false（先于指纹判）', mk({ approved: false }), 'CAO_NOT_APPROVED'],
    ['⑪ 块前伪键·原文', sigFn(mk({ note: '例 content_sha256_16: "AAAA"' })), 'PASS'],
    ['⑪ 块前伪键·签后只改伪键值', sigFn(mk({ note: '例 content_sha256_16: "AAAA"' })).replace('AAAA', 'ZZZZ'), 'CONTENT_CHANGED'],
    ['B1 带 BOM 件（签时即带·指纹含 BOM）', s_b, 'PASS'],
    ['B2 无 BOM 签·签后加 BOM', FP_BOM + s_nb, 'CONTENT_CHANGED'],
    ['B3 带 BOM 签·签后删 BOM', s_b.slice(1), 'CONTENT_CHANGED'],
    ['B4 带 BOM·未批', FP_BOM + mk({ approved: false }), 'CAO_NOT_APPROVED'],
    ['R-b 签时即无 commit 键（信息字段可缺）→ 挂', s_nc, 'PASS'],
    ['R-b2 签时有 commit 键·签后把整键删掉 → 拒', dDelCommit, 'CONTENT_CHANGED'],
    ['R-b3 签后给 commit 回填值 → 不影响', dSigned.replace('"commit": ""', '"commit": "' + 'f'.repeat(40) + '"'), 'PASS'],
    ['R-c 指纹畸形（非小写 hex）→ 重签', malformed(dSigned), 'FINGERPRINT_MISSING'],
    ['R-c2 指纹长度 15', dSigned.replace(cshaOf(dSigned), cshaOf(dSigned).slice(0, 15)), 'FINGERPRINT_MISSING'],
    ['R-c3 指纹含非 hex 字符 g', dSigned.replace(cshaOf(dSigned), 'gggggggggggggggg'), 'FINGERPRINT_MISSING'],
  ];
  for (const [name, input, want] of CASES) {
    const raw = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
    const got = charterGateCheck(raw).code;
    assert.equal(got, want, name + '：got=' + got + ' want=' + want);
  }
});

test('CAO v1.1 语义 7 案（verify 封装+reason 字串+R2/R4 持续有效面）', async () => {
  const { caoApprovalGate, verifyCharterContentAnchor, fingerprintBytes } = await import('../../src/fade001/round_runner.ts');
  // R4：reason 字串（R2/R4 持续有效面）
  const g = caoApprovalGate(undefined);
  assert.equal(g.ok, false);
  assert.equal(g.code, 'CAO_NOT_APPROVED');
  assert.equal(g.reason, 'CAO 批缺失·拒挂任务书');
  for (const k of ['reason', 'detail', 'expected', 'fix']) assert.ok(String(g[k] ?? '').length > 0, k);
  const mk = (commit, csha) => JSON.stringify({
    task_id: 'T', authorization: { scope: 'construction' },
    cao_approval: { approved: true, approver: 'CAO', approved_at: 't', commit: commit, content_sha256_16: csha },
  }) + FP_LF;
  const repo = mkdtempSync(path.join(tmpdir(), 'cao-v11-'));
  try {
    const p = path.join(repo, 'c.json');
    // ① 真签过：签时形态算指纹→值回填（commit 回填=信息字段不判）
    const f = fingerprintBytes(Buffer.from(mk('', ''), 'utf8'))[0];
    writeFileSync(p, mk('f'.repeat(40), f), 'utf8');
    const r1 = verifyCharterContentAnchor(p);
    assert.equal(r1.state, 'ok');
    assert.equal(r1.code, 'PASS');
    // ② 缺指纹拒 FINGERPRINT_MISSING（宽容面退役——commit 空不放行）
    writeFileSync(p, mk('', ''), 'utf8');
    const r2 = verifyCharterContentAnchor(p);
    assert.equal(r2.state, 'mismatch');
    assert.equal(r2.code, 'FINGERPRINT_MISSING');
    // ③ 内容改拒 CONTENT_CHANGED（签后真改动）
    writeFileSync(p, mk('f'.repeat(40), f).replace('"construction"', '"ignition"'), 'utf8');
    const r3 = verifyCharterContentAnchor(p);
    assert.equal(r3.state, 'mismatch');
    assert.equal(r3.code, 'CONTENT_CHANGED');
    // ⑤ 解析失败拒 GATE_TOOL_FAIL（取值失败≠空值放行）
    writeFileSync(p, '{ not json', 'utf8');
    const r5 = verifyCharterContentAnchor(p);
    assert.equal(r5.state, 'tool_fail');
    assert.equal(r5.code, 'GATE_TOOL_FAIL');
    // ⑥ 带 BOM 件过且指纹保 BOM（签时即带·指纹含 BOM）
    const fb = fingerprintBytes(Buffer.from(FP_BOM + mk('', ''), 'utf8'))[0];
    assert.notEqual(fb, f, 'BOM 计入自证（V04!=V01 同构）');
    writeFileSync(p, FP_BOM + mk('', fb), 'utf8');
    const r6 = verifyCharterContentAnchor(p);
    assert.equal(r6.state, 'ok');
    // ⑦ CRLF 重检出过（签时 LF·签后 CRLF 重写）
    writeFileSync(p, mk('f'.repeat(40), f).split(FP_LF).join(FP_CR + FP_LF), 'utf8');
    const r7 = verifyCharterContentAnchor(p);
    assert.equal(r7.state, 'ok');
    // ⑧ 读取失败 → GATE_TOOL_FAIL（文件不存在 fail-closed）
    const r8 = verifyCharterContentAnchor(path.join(repo, 'no-such.json'));
    assert.equal(r8.state, 'tool_fail');
    assert.equal(r8.code, 'GATE_TOOL_FAIL');
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

// ── DP-058-1 采纳开关语义接线白盒案族（notice-161·CTO 勘正 E/F/补①③+补勘正三）──
// 任务书 verify 四例：①ADOPT=1 且上轮候选分支仍在→施工步 skipped（reason 含上轮候选未消化）
// ②影子态候选仍在→施工步照常（不加此道）③ADOPT=1 不再因『采纳未接线』skipped
// ④≠1 影子态行为与基线一致；＋补勘正三：跳过落 chain-journal build_step_skipped
// （reason=candidate_undigested·带 waiting_for_round/wait_rounds）。
// 触发道域白盒（TRICO_TC_ROOT fixture+签批 charter 自证形照 P4 挂载先例）。
const ADOPT_ENV = 'FADE_CHARTER_BUILD_ADOPT';

async function dp058Fixture(runDir: string): Promise<{ charter: string; tcRoot: string; restore: () => void }> {
  const tcRoot = mkdtempSync(path.join(tmpdir(), 'dp058-tc-'));
  const prevAdopt = process.env[ADOPT_ENV];
  const prevTc = process.env.TRICO_TC_ROOT;
  process.env.TRICO_TC_ROOT = tcRoot;
  const { charterGateCheck, fingerprintBytes } = await import('../../src/fade001/charter_fingerprint.ts');
  const baseDoc = { k: 1, cao_approval: { approved: true, approver: 'CAO', approved_at: 't', commit: '', content_sha256_16: '' } };
  const fp = fingerprintBytes(Buffer.from(JSON.stringify(baseDoc, null, 2) + '\n', 'utf8'))[0];
  baseDoc.cao_approval.content_sha256_16 = fp;
  const charter = path.join(runDir, 'charter-dp058.json');
  writeFileSync(charter, JSON.stringify(baseDoc, null, 2) + '\n', 'utf8');
  assert.equal(charterGateCheck(readFileSync(charter)).code, 'PASS', 'fixture 自证=过门形态');
  const restore = () => {
    if (prevAdopt === undefined) delete process.env[ADOPT_ENV]; else process.env[ADOPT_ENV] = prevAdopt;
    if (prevTc === undefined) delete process.env.TRICO_TC_ROOT; else process.env.TRICO_TC_ROOT = prevTc;
    rmSync(tcRoot, { recursive: true, force: true });
  };
  return { charter, tcRoot, restore };
}

test('DP-058-1 ①ADOPT=1 且候选分支仍在→施工步 skipped（reason 含未消化·r7 零 waiting 形）', async () => {
  const runDir = mkdtempSync(path.join(tmpdir(), 'rr-dp058-'));
  const { charter, restore } = await dp058Fixture(runDir);
  const prev = process.env[ADOPT_ENV];
  process.env[ADOPT_ENV] = '1';
  seedFlag({ flag: 'test', authority_ref: 'dp058' });
  try {
    const io = makeIo(root, makeRunner([]), undefined);
    const st: any = { round_count: 3, build_rollback_pending: false, build_fail_streak: 0,
      last_build_branch: 'fade001/evolve/x/r3', last_build_round: 3, last_build_base: 'aabbcc' };
    const out = await runCharterBuild(io, st, { run_id: 'd1', runDir } as RoundParams, runDir, charter);
    assert.equal(out.action, 'skipped');
    assert.ok((out.reason ?? '').includes('未消化'), `reason 含未消化: ${out.reason}`);
    // r7 改判：waiting 面取消（过渡期照清留痕零 waiting——消化面 grade_absent 承载）
    assert.equal(st.build_wait_rounds, undefined, 'waiting 面取消=零增量（r7 形）');
    // 补勘正三：chain-journal 落 build_step_skipped（零 waiting 字段）
    const jl = readFileSync(path.join(runDir, 'chain-journal.jsonl'), 'utf8').trim().split('\n');
    const hit = jl.map((l) => JSON.parse(l)).find((e) => e.event === 'build_step_skipped');
    assert.ok(hit, 'journal 落 build_step_skipped');
    assert.equal(hit.reason, 'candidate_undigested');
    assert.ok(!('waiting_for_round' in hit) && !('wait_rounds' in hit), '零 waiting 字段（r7 取消形）');
  } finally { process.env[ADOPT_ENV] = prev; restore(); rmSync(runDir, { recursive: true, force: true }); }
});

test('DP-058-1 ②④影子态（ADOPT≠1）候选在→不加此道（照常进施工体）+基线一致', async () => {
  const runDir = mkdtempSync(path.join(tmpdir(), 'rr-dp058-'));
  const { charter, restore } = await dp058Fixture(runDir);
  const prev = process.env[ADOPT_ENV];
  delete process.env[ADOPT_ENV];   // ≠1 影子态
  seedFlag({ flag: 'test', authority_ref: 'dp058' });
  try {
    const io = makeIo(root, makeRunner([]), undefined);
    const st: any = { round_count: 3, build_rollback_pending: false, build_fail_streak: 0,
      last_build_branch: 'fade001/evolve/x/r3', last_build_round: 3, last_build_base: 'aabbcc' };
    const out = await runCharterBuild(io, st, { run_id: 'd2', runDir } as RoundParams, runDir, charter);
    // 触发道域：无候选道——施工体后行（worktree 面在测试域 fail=tcRoot 非仓·非候选道 skip）
    assert.ok((out.reason ?? '').includes('worktree') || (out.reason ?? '').includes('任务书'),
      `影子态=进施工体后行（非候选道）: ${out.reason}`);
    assert.ok(!(out.reason ?? '').includes('未消化'), `影子态零候选道: ${out.reason}`);
    assert.equal(st.build_wait_rounds, undefined, '影子态零 wait_rounds 增量');
    // journal 零 build_step_skipped（影子态不落此事件）
    if (existsSync(path.join(runDir, 'chain-journal.jsonl'))) {
      const jl = readFileSync(path.join(runDir, 'chain-journal.jsonl'), 'utf8').trim().split('\n');
      assert.ok(!jl.some((l) => l.includes('build_step_skipped')), '影子态零 build_step_skipped 落痕');
    }
  } finally { process.env[ADOPT_ENV] = prev; restore(); rmSync(runDir, { recursive: true, force: true }); }
});

test('DP-058-1 ③ADOPT=1 无候选在→不再因「采纳未接线」skipped（E 拆除面）', async () => {
  const runDir = mkdtempSync(path.join(tmpdir(), 'rr-dp058-'));
  const { charter, restore } = await dp058Fixture(runDir);
  const prev = process.env[ADOPT_ENV];
  process.env[ADOPT_ENV] = '1';
  seedFlag({ flag: 'test', authority_ref: 'dp058' });
  try {
    const io = makeIo(root, makeRunner([]), undefined);
    const st: any = { round_count: 3, build_rollback_pending: false, build_fail_streak: 0, last_build_branch: null };
    const out = await runCharterBuild(io, st, { run_id: 'd3', runDir } as RoundParams, runDir, charter);
    assert.ok(!(out.reason ?? '').includes('采纳未接线'), `E 拆除面: ${out.reason}`);
    // 过补①道（无候选零阻）→施工体面（worktree/任务书面非「采纳未接线」域）
  } finally { process.env[ADOPT_ENV] = prev; restore(); rmSync(runDir, { recursive: true, force: true }); }
});

test('DP-058-1 补②锚：built 置 0 面+回退清候选归 0 面（rollbackLastBuild 清点）', async () => {
  const runDir = mkdtempSync(path.join(tmpdir(), 'rr-dp058-'));
  const io = makeIo(root, makeRunner([]), undefined);
  const st: any = { round_count: 3, build_wait_rounds: 2, last_build_round: 3,
    last_build_branch: 'fade001/evolve/x/r3', last_build_base: 'aabbcc' };
  const { rollbackLastBuild } = await import('../../src/fade001/round_runner.ts');
  const realTc = process.env.TRICO_TC_ROOT;
  process.env.TRICO_TC_ROOT = mkdtempSync(path.join(tmpdir(), 'dp058-tcb-'));
  try {
    rollbackLastBuild(io, st as RunnerState, process.env.TRICO_TC_ROOT);
    assert.equal(st.build_wait_rounds, null, '回退清候选→wait_rounds 置 null（r7 形）');
    assert.equal(st.last_build_round, null, '回退清候选→last_build_round 归 0');
  } finally {
    if (realTc === undefined) delete process.env.TRICO_TC_ROOT; else process.env.TRICO_TC_ROOT = realTc;
    rmSync(runDir, { recursive: true, force: true });
  }
});

// ── DP-058-3 新边界用例五例（r7 修形·释放/归零拆两件·往轮判定 bsAction/退用双形）──
// ①消化清零正例（streak=1 往轮→释放+journal streak_cleared=true from=1·streak=0）
//  +两变体（streak=0 往轮→仍释放 streak_cleared=false／评分缺席 grade_absent=true 照清）
// ②当轮 built 不清零（r7 重写：bs.action='built'→digest false·streak 仍 1·branch 仍在·无 journal
//  ——值席 3d6d8f8 用例②假测勘正承录）③ADOPT=1 施工步不再 skipped（桩）④候选在→skipped
//  +journal ⑤消化清零后施工步可再触发。消化面=digestCandidateIfReady 直调（opts 白盒形）。
const DP058_ENV = 'FADE_CHARTER_BUILD_ADOPT';

function dp058CandidateSt(): any {
  return { round_count: 5, build_fail_streak: 1, build_rollback_pending: false,
    last_build_branch: 'fade001/evolve/x/r5', last_build_base: 'bbccdd',
    last_build_adopt: true, last_build_round: 3, build_wait_rounds: null };
    // last_build_round=3 < round_count-1=4：退用形判=往轮 ✓（r7 退用形白盒基线）
}

test('DP-058-3 ①消化清零正例（streak=1 往轮→释放+journal streak_cleared=true from=1·归零）', async () => {
  const { digestCandidateIfReady } = await import('../../src/fade001/round_runner.ts');
  const io = makeIo(root, makeRunner([]), undefined);
  const st = dp058CandidateSt();
  const prev = process.env[DP058_ENV];
  process.env[DP058_ENV] = '1';
  try {
    const digested = digestCandidateIfReady(io, st, root, { bsAction: 'skipped', gradeAbsent: false });
    assert.equal(digested, true);
    assert.deepEqual(
      [st.last_build_branch, st.last_build_base, st.last_build_adopt, st.last_build_round, st.build_wait_rounds],
      [null, null, null, null, null], '无条件释放五字段置 null（r7 形）');
    assert.equal(st.build_fail_streak, 0, '仅 streak>0 归零');
    const jl = readFileSync(path.join(root, 'chain-journal.jsonl'), 'utf8').trim().split('\n');
    const hit = jl.map((l) => JSON.parse(l)).find((e) => e.event === 'candidate_digested');
    assert.ok(hit);
    assert.equal(hit.streak_cleared, true);
    assert.equal(hit.from, 1, 'journal from=streak');
    assert.equal(hit.grade_absent, false);
  } finally { if (prev === undefined) delete process.env[DP058_ENV]; else process.env[DP058_ENV] = prev; }
});

test('DP-058-3 ①变体a：streak=0 往轮→仍释放·journal streak_cleared=false（不记归零）', async () => {
  const { digestCandidateIfReady } = await import('../../src/fade001/round_runner.ts');
  const io = makeIo(root, makeRunner([]), undefined);
  const st = dp058CandidateSt();
  st.build_fail_streak = 0;
  const prev = process.env[DP058_ENV];
  process.env[DP058_ENV] = '1';
  try {
    const digested = digestCandidateIfReady(io, st, root, { bsAction: 'skipped', gradeAbsent: false });
    assert.equal(digested, true, 'streak=0 往轮=仍释放（不以 streak>0 为 digest 之门——r7 核心勘正）');
    assert.equal(st.last_build_branch, null, '五字段释放照做');
    assert.equal(st.build_fail_streak, 0, 'streak 保 0（零归零动作）');
    const jl = readFileSync(path.join(root, 'chain-journal.jsonl'), 'utf8').trim().split('\n');
    const hit = jl.map((l) => JSON.parse(l)).find((e) => e.event === 'candidate_digested');
    assert.equal(hit.streak_cleared, false, 'journal streak_cleared=false');
    assert.ok(!('from' in hit), '零 from 键（未归零）');
  } finally { if (prev === undefined) delete process.env[DP058_ENV]; else process.env[DP058_ENV] = prev; }
});

test('DP-058-3 ①变体b：评分缺席→照清·journal grade_absent=true', async () => {
  const { digestCandidateIfReady } = await import('../../src/fade001/round_runner.ts');
  const io = makeIo(root, makeRunner([]), undefined);
  const st = dp058CandidateSt();
  const prev = process.env[DP058_ENV];
  process.env[DP058_ENV] = '1';
  try {
    const digested = digestCandidateIfReady(io, st, root, { bsAction: 'skipped', gradeAbsent: true });
    assert.equal(digested, true, '过渡期照清（r7 02:28 改判）');
    const jl = readFileSync(path.join(root, 'chain-journal.jsonl'), 'utf8').trim().split('\n');
    const hit = jl.map((l) => JSON.parse(l)).find((e) => e.event === 'candidate_digested');
    assert.equal(hit.grade_absent, true, 'journal grade_absent=true 面载');
  } finally { if (prev === undefined) delete process.env[DP058_ENV]; else process.env[DP058_ENV] = prev; }
});

test('DP-058-3 ②当轮 built 不清零（r7 重写：bs.action=built→false·streak 仍 1·branch 仍在·无 journal）', async () => {
  const { digestCandidateIfReady } = await import('../../src/fade001/round_runner.ts');
  const io = makeIo(root, makeRunner([]), undefined);
  const st = dp058CandidateSt();
  st.last_build_round = 5;   // 当轮 built 形（round_count=5·5>=4=退用形同判 false）
  st.build_fail_streak = 1;
  const prev = process.env[DP058_ENV];
  process.env[DP058_ENV] = '1';
  try {
    // bsAction 显式形（可达优先）
    assert.equal(digestCandidateIfReady(io, st, root, { bsAction: 'built', gradeAbsent: false }), false,
      '当轮 built=不释放无 journal（CTO 必修①·3d6d8f8 漏实现勘正）');
    assert.equal(st.build_fail_streak, 1, 'streak 仍 1');
    assert.equal(st.last_build_branch, 'fade001/evolve/x/r5', 'branch 仍在');
    assert.ok(!existsSync(path.join(root, 'chain-journal.jsonl')) ||
      !readFileSync(path.join(root, 'chain-journal.jsonl'), 'utf8').includes('candidate_digested'), '无 journal');
    // 退用形（bsAction 省略·last_build_round=5>=round_count-1=4 同判 false）
    assert.equal(digestCandidateIfReady(io, st, root, { gradeAbsent: false }), false, '退用形同判（自增补偿形）');
  } finally { if (prev === undefined) delete process.env[DP058_ENV]; else process.env[DP058_ENV] = prev; }
});

test('DP-058-3 ③④ADOPT=1 施工步不 skip（无候选·桩）/候选在→skipped+journal 断言', async () => {
  const runDir = mkdtempSync(path.join(tmpdir(), 'rr-dp0583-'));
  const { charter, restore } = await dp058Fixture(runDir);
  const prev = process.env[DP058_ENV];
  process.env[DP058_ENV] = '1';
  seedFlag({ flag: 'test', authority_ref: 'dp058' });
  try {
    const io = makeIo(root, makeRunner([]), undefined);
    // ③无候选：零 skipped 拒面（施工代理桩·进施工体）
    const st3: any = { round_count: 5, build_rollback_pending: false, build_fail_streak: 0, last_build_branch: null };
    const o3 = await runCharterBuild(io, st3, { run_id: 'c3', runDir } as RoundParams, runDir, charter);
    assert.ok(!(o3.reason ?? '').includes('采纳未接线') && !(o3.reason ?? '').includes('未消化'),
      `③施工体后行: ${o3.reason}`);
    // ④候选在：skipped+journal build_step_skipped（零 waiting 字段 r7 形）
    const st4: any = { round_count: 5, build_rollback_pending: false, build_fail_streak: 0,
      last_build_branch: 'fade001/evolve/x/r5', last_build_round: 3, last_build_base: 'bbccdd', build_wait_rounds: null };
    const o4 = await runCharterBuild(io, st4, { run_id: 'c4', runDir } as RoundParams, runDir, charter);
    assert.equal(o4.action, 'skipped');
    assert.ok((o4.reason ?? '').includes('未消化'));
    const jl = readFileSync(path.join(runDir, 'chain-journal.jsonl'), 'utf8').trim().split('\n');
    const hit = jl.map((l) => JSON.parse(l)).find((e) => e.event === 'build_step_skipped');
    assert.ok(hit, 'chain-journal 落 build_step_skipped');
    assert.equal(hit.reason, 'candidate_undigested');
    assert.ok(!('wait_rounds' in hit), '零 waiting 字段（r7 取消形）');
  } finally { if (prev === undefined) delete process.env[DP058_ENV]; else process.env[DP058_ENV] = prev; restore(); rmSync(runDir, { recursive: true, force: true }); }
});

test('DP-058-3 ⑤消化清零后施工步可再触发（候选字段已清空=补①道零阻）', async () => {
  const runDir = mkdtempSync(path.join(tmpdir(), 'rr-dp0583-'));
  const { charter, restore } = await dp058Fixture(runDir);
  const { digestCandidateIfReady } = await import('../../src/fade001/round_runner.ts');
  const prev = process.env[DP058_ENV];
  process.env[DP058_ENV] = '1';
  seedFlag({ flag: 'test', authority_ref: 'dp058' });
  try {
    const io = makeIo(root, makeRunner([]), undefined);
    const st = dp058CandidateSt();
    st.round_count = 5;
    digestCandidateIfReady(io, st, root, { bsAction: 'skipped', gradeAbsent: false });
    assert.equal(st.last_build_branch, null, '消化后候选零在');
    const out = await runCharterBuild(io, st, { run_id: 'c5', runDir } as RoundParams, runDir, charter);
    assert.ok(!(out.reason ?? '').includes('未消化'), `消化后零候选道阻: ${out.reason}`);
    assert.ok((out.reason ?? '').includes('worktree') || (out.reason ?? '').includes('任务书'),
      `施工步再触发（施工体后行）: ${out.reason}`);
  } finally { if (prev === undefined) delete process.env[DP058_ENV]; else process.env[DP058_ENV] = prev; restore(); rmSync(runDir, { recursive: true, force: true }); }
});


test('12-06 修：resolveWeekDir 短形推（staging/mount 共用面）', async () => {
  const { resolveWeekDir } = await import('../../src/fade001/round_runner.ts');
  const td = mkdtempSync(path.join(tmpdir(), 'wk-'));
  mkdirSync(path.join(td, '2026-W49'), { recursive: true });
  mkdirSync(path.join(td, '2026-W48'), { recursive: true });
  assert.equal(resolveWeekDir(td, 'W49').week, '2026-W49');
  assert.equal(resolveWeekDir(td, 'W49').code, 'inferred');
  assert.equal(resolveWeekDir(td, '2026-W49').code, 'long');
  assert.equal(resolveWeekDir(td, 'W50').week, null);        // 零候选=ambiguous 拒
  assert.equal(resolveWeekDir(td, 'W4').week, null);        // 形不合=invalid
  rmSync(td, { recursive: true, force: true });
});

test('14:55 治三件：联锁判据位=TMV 面（待批未签拒/re-verify 无锚拒/有锚放/已签放）', async () => {
  const { checkPendingCharterInterlock } = await import('../../src/fade001/round_runner.ts');
  const td = mkdtempSync(path.join(tmpdir(), 'il-'));
  const sd = path.join(td, 'docs', 'workflow', 'operating-records', '2026-W50', 'charter-staging', 'RUN-X');
  mkdirSync(sd, { recursive: true });
  writeFileSync(path.join(sd, 'charter-123.json'), JSON.stringify({ signed: 0 }), 'utf8');
  const base = { tmvRoot: td, toWeek: 'W50' };
  const r1 = checkPendingCharterInterlock({ ...base });
  assert.equal(r1.blocked, true);
  assert.equal(r1.code, 'ignite_refused_pending_charter');
  assert.ok((r1.pending_files ?? []).length >= 1);
  const r2 = checkPendingCharterInterlock({ ...base, re_verify: true });
  assert.equal(r2.blocked, true);
  assert.equal(r2.code, 're_verify_fix_ref_missing');
  assert.equal(checkPendingCharterInterlock({ ...base, re_verify: true, fix_ref: 'abc1234' }).blocked, false);
  writeFileSync(path.join(sd, 'charter-123.json'), JSON.stringify({ signed: 1 }), 'utf8');
  assert.equal(checkPendingCharterInterlock({ ...base }).blocked, false);
  rmSync(td, { recursive: true, force: true });
});

test('15:01 exit 4 断言：interlockExitCode 两码→4·余→0', async () => {
  const { interlockExitCode } = await import('../../src/fade001/round_runner.ts');
  assert.equal(interlockExitCode({ kind: 'failed', detail: 'ignite_refused_pending_charter: 待批件未签 1 件' }), 4);
  assert.equal(interlockExitCode({ kind: 'failed', detail: 're_verify_fix_ref_missing: 无锚' }), 4);
  assert.equal(interlockExitCode({ kind: 'failed', detail: 'other failure' }), 0);
  assert.equal(interlockExitCode(null), 0);
});

test('15:3x 版本分层 C 面：checkCostPreauth 三态（缺拒/mock 免/有授权放）', async () => {
  const { checkCostPreauth } = await import('../../src/fade001/round_runner.ts');
  const td = mkdtempSync(path.join(tmpdir(), 'cp-'));
  assert.equal(checkCostPreauth(td, 'run-1').code, 'cost_preauth_missing');
  assert.equal(checkCostPreauth(td, 'devmock-9').code, 'mock_exempt');
  writeFileSync(path.join(td, 'cost-preauth.json'), JSON.stringify({ approved_by: 'CFO', cap_cny: 10, version_tier: 'prerelease' }), 'utf8');   // mrg-3 随件修（CTO 裁·fixture 对齐 C6/P10② 新严形·非改实现）
  assert.equal(checkCostPreauth(td, 'run-1').code, 'ok');
  rmSync(td, { recursive: true, force: true });
});

test('16:24 作废件 skip：INVALIDATED 标记→skip+journal／无标记仍拒', async () => {
  const { checkPendingCharterInterlock } = await import('../../src/fade001/round_runner.ts');
  const td = mkdtempSync(path.join(tmpdir(), 'inv-'));
  const sd = path.join(td, 'docs', 'workflow', 'operating-records', '2026-W50', 'charter-staging', 'RUN-Y');
  mkdirSync(sd, { recursive: true });
  writeFileSync(path.join(sd, 'charter-1.json'), JSON.stringify({ signed: 0 }), 'utf8');
  // ① 无标记仍拒
  assert.equal(checkPendingCharterInterlock({ tmvRoot: td, toWeek: 'W50' }).code, 'ignite_refused_pending_charter');
  // ② INVALIDATED 标记→skip（放行）+journal 留痕
  writeFileSync(path.join(sd, 'INVALIDATED-dev-stage-artifact.md'), 'void', 'utf8');
  const rd = path.join(td, 'run');
  mkdirSync(rd, { recursive: true });
  const r2 = checkPendingCharterInterlock({ tmvRoot: td, toWeek: 'W50', runDir: rd });
  assert.equal(r2.blocked, false);
  const jp = path.join(rd, 'chain-journal.jsonl');
  assert.ok(existsSync(jp));
  assert.ok(readFileSync(jp, 'utf8').includes('charter_invalidated_skipped'));
  rmSync(td, { recursive: true, force: true });
});

test('16:26 四态对齐：checkCostPreauth expired/run_id_mismatch/cap_cny', async () => {
  const { checkCostPreauth } = await import('../../src/fade001/round_runner.ts');
  const td = mkdtempSync(path.join(tmpdir(), 'cp4-'));
  writeFileSync(path.join(td, 'cost-preauth.json'), JSON.stringify({ approved_by: 'CFO', expires_at: '2020-01-01T00:00:00Z', version_tier: 'prerelease' }), 'utf8');   // mrg-3 随件修
  assert.equal(checkCostPreauth(td, 'r1').code, 'cost_preauth_expired');
  writeFileSync(path.join(td, 'cost-preauth.json'), JSON.stringify({ approved_by: 'CFO', run_id: 'other', version_tier: 'prerelease' }), 'utf8');   // mrg-3 随件修
  assert.equal(checkCostPreauth(td, 'r1').code, 'cost_preauth_run_id_mismatch');
  writeFileSync(path.join(td, 'cost-preauth.json'), JSON.stringify({ approved_by: 'CFO', cap_cny: 10, version_tier: 'prerelease' }), 'utf8');   // mrg-3 随件修
  assert.equal(checkCostPreauth(td, 'r1').code, 'ok');
  rmSync(td, { recursive: true, force: true });
});

test('16:27 联锁 mock 豁免：devmock-/FADE_MOCK→skip+journal／非 mock 仍拒', async () => {
  const { checkPendingCharterInterlock } = await import('../../src/fade001/round_runner.ts');
  const td = mkdtempSync(path.join(tmpdir(), 'mm-'));
  const sd = path.join(td, 'docs', 'workflow', 'operating-records', '2026-W50', 'charter-staging', 'RUN-Z');
  mkdirSync(sd, { recursive: true });
  writeFileSync(path.join(sd, 'charter-1.json'), JSON.stringify({ signed: 0 }), 'utf8');
  const rd = path.join(td, 'run');
  mkdirSync(rd, { recursive: true });
  // ① devmock- 前缀→skip
  const r1 = checkPendingCharterInterlock({ tmvRoot: td, toWeek: 'W50', run_id: 'devmock-123', runDir: rd });
  assert.equal(r1.blocked, false);
  assert.equal(r1.code, 'charter_mock_skipped');
  assert.ok(readFileSync(path.join(rd, 'chain-journal.jsonl'), 'utf8').includes('charter_mock_skipped'));
  // ② 非 mock 仍拒
  assert.equal(checkPendingCharterInterlock({ tmvRoot: td, toWeek: 'W50', run_id: 'real-run', runDir: rd }).code, 'ignite_refused_pending_charter');
  rmSync(td, { recursive: true, force: true });
});

test('17:14 mock 产物隔离：mock:true 水印件 skip 联锁', async () => {
  const { checkPendingCharterInterlock } = await import('../../src/fade001/round_runner.ts');
  const td = mkdtempSync(path.join(tmpdir(), 'mw-'));
  const sd = path.join(td, 'docs', 'workflow', 'operating-records', '2026-W50', 'charter-staging', 'RUN-M');
  mkdirSync(sd, { recursive: true });
  writeFileSync(path.join(sd, 'charter-m1.json'), JSON.stringify({ signed: 0, mock: true }), 'utf8');
  // mock 水印件→skip（放行）
  assert.equal(checkPendingCharterInterlock({ tmvRoot: td, toWeek: 'W50' }).blocked, false);
  // 真件（无 mock 水印）→仍拒
  writeFileSync(path.join(sd, 'charter-r1.json'), JSON.stringify({ signed: 0 }), 'utf8');
  assert.equal(checkPendingCharterInterlock({ tmvRoot: td, toWeek: 'W50' }).code, 'ignite_refused_pending_charter');
  rmSync(td, { recursive: true, force: true });
});

test('18:09 嵌套解包：checkCostPreauth 兼容 {cost_preauth:{…}}/平铺', async () => {
  const { checkCostPreauth } = await import('../../src/fade001/round_runner.ts');
  const td = mkdtempSync(path.join(tmpdir(), 'nu-'));
  writeFileSync(path.join(td, 'cost-preauth.json'), JSON.stringify({ cost_preauth: { approved_by: 'CFO', cap_cny: 10, version_tier: 'prerelease' } }), 'utf8');   // mrg-3 随件修
  assert.equal(checkCostPreauth(td, 'r1').code, 'ok');
  writeFileSync(path.join(td, 'cost-preauth.json'), JSON.stringify({ approved_by: 'CFO', cap_cny: 10, version_tier: 'prerelease' }), 'utf8');   // mrg-3 随件修
  assert.equal(checkCostPreauth(td, 'r1').code, 'ok');
  rmSync(td, { recursive: true, force: true });
});
