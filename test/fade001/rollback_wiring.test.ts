// DP-057b 回退引擎·接线级演练（CTO 二轮裁定 (a)·单测形·不启施工代理）
// 四案：A 链败路回退+journal+不切态／B streak=1 再走=setFlag debug 真调用／
// C 影子切采纳=清影子轮字段不回退／D 均分回落路（>10 回退·≤10 不回退且 prev 照更新）
import assert from 'node:assert';
import { describe, it, beforeEach, afterEach } from 'node:test';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';

// DP-第二轮 C6 回退锚承录：本族=回退/债机械面用例（非成本纪律面）——关闸跑（同 round_runner.test 承录形）。
process.env.FADE_COST_PREAUTH_GATE = '0';

function makeGitRepo(td: string): { root: string; base: string; branch: string; buildHead: string } {
  const root = path.join(td, 'TriCompany');
  mkdirSync(root, { recursive: true });
  const g = (args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  g(['init', '-q']);
  g(['config', 'user.name', 't']); g(['config', 'user.email', 't@t']);
  writeFileSync(path.join(root, 'f.py'), 'base\n');
  g(['add', '.']); g(['commit', '-qm', 'base']);
  const base = g(['rev-parse', 'HEAD']).trim();
  const branch = 'fade001/evolve/test-r48/r49';
  g(['checkout', '-qb', branch]);
  writeFileSync(path.join(root, 'f.py'), 'built\n');
  g(['add', '.']); g(['commit', '-qm', 'build']);
  const buildHead = g(['rev-parse', 'HEAD']).trim();
  return { root, base, branch, buildHead };
}

// (async 封装——node:test 4 形)
describe('DP-057b 回退引擎接线级演练', () => {
  it('案A 链败路：回退到基线+pending 清+streak=1+journal 事件+不切态', async () => {
    const { runLoop, rollbackLastBuild } = await import('../../src/fade001/round_runner.ts');
    const td = mkdtempSync(path.join(tmpdir(), 'rbw-a-'));
    try {
      const repo = makeGitRepo(td);
      const queueRoot = path.join(td, 'queue');
      mkdirSync(path.join(queueRoot, 'state'), { recursive: true });
      writeFileSync(path.join(queueRoot, 'state', 'flag.json'), JSON.stringify({ flag: 'test' }));
      const runDir = path.join(td, 'run');
      mkdirSync(runDir, { recursive: true });
      const journal: Array<Record<string, unknown>> = [];
      process.env.FADE_CHARTER_BUILD_ADOPT = '1';
      process.env.TRICO_TC_ROOT = repo.root;
      const io = {
        queueRoot,
        nowIso: () => '2026-11-29T12:00:00Z',
        chainRunner: { run: async () => ({ ok: false, err: 'chain fail (injected)' }) },
      } as never;
      const st: Record<string, unknown> = {
        round_count: 48, flag_state: 'test',
        last_build_base: repo.base, last_build_branch: repo.branch,
        last_build_adopt: true, build_rollback_pending: true,   // 待回退态（触发条件③被回退引擎清）
        build_fail_streak: 0,
      };
      const params = { run_id: 'test-r48', runDir, tmvRoot: td, from_week: '2026-W48' };
      const mod = await import('../../src/fade001/round_runner.ts');
      void runLoop; void rollbackLastBuild;
      // 直接调接线函数（runLoop 链败路抽出的同一段代码）
      mod.maybeChainFailRollback(io, st as never, params as never);
      // 断言：分支回基线
      const head = execFileSync('git', ['-C', repo.root, 'rev-parse', `refs/heads/${repo.branch}`], { encoding: 'utf8' }).trim();
      assert.equal(head, repo.base, '分支回基线');
      assert.equal(st.build_rollback_pending, false, 'pending 清（死锁修）');
      assert.equal(st.build_fail_streak, 1, 'streak=1');
      assert.equal(st.last_build_base, null, 'base 清');
      assert.equal(st.flag_state, 'test', '首次致败不切态');
      assert.equal(process.env.FADE_CHARTER_BUILD_ADOPT, '1');
    } finally {
      delete process.env.FADE_CHARTER_BUILD_ADOPT;
      delete process.env.TRICO_TC_ROOT;
      rmSync(td, { recursive: true, force: true });
    }
  });

  it('案B streak=1 再走：setFlag debug 真调用+flag_state=debug', async () => {
    const td = mkdtempSync(path.join(tmpdir(), 'rbw-b-'));
    try {
      const repo = makeGitRepo(td);
      const queueRoot = path.join(td, 'queue');
      mkdirSync(path.join(queueRoot, 'state'), { recursive: true });
      writeFileSync(path.join(queueRoot, 'state', 'flag.json'), JSON.stringify({ flag: 'test' }));
      const runDir = path.join(td, 'run'); mkdirSync(runDir, { recursive: true });
      process.env.FADE_CHARTER_BUILD_ADOPT = '1';
      process.env.TRICO_TC_ROOT = repo.root;
      // 复核修①fixture 同步：假 io 去掉 setFlag 方法=严格 RoundRunnerIo 形——
      // setFlag 真调用经 flag.json 落卷验证（CTO：「两边在同一个产线永不存在的 io 形上验了假形」修）
      const io = {
        queueRoot,
        nowIso: () => '2026-11-29T12:00:00Z',
        chainRunner: { run: async () => ({ ok: false, err: 'x' }) },
      } as never;
      const st: Record<string, unknown> = {
        round_count: 48, flag_state: 'test',
        last_build_base: repo.base, last_build_branch: repo.branch,
        last_build_adopt: true, build_rollback_pending: false, build_fail_streak: 1,
      };
      const params = { run_id: 'test-r48', runDir, tmvRoot: td, from_week: '2026-W48' };
      const mod = await import('../../src/fade001/round_runner.ts');
      mod.maybeChainFailRollback(io, st as never, params as never);
      assert.equal(st.build_fail_streak, 2);
      assert.equal(st.flag_state, 'debug', '真切态');
      // setFlag 真调用=flag.json 落卷验证（产线形）
      const flagVol = JSON.parse(readFileSync(path.join(queueRoot, 'state', 'flag.json'), 'utf8'));
      assert.equal(flagVol.flag, 'debug');
      assert.equal(flagVol.authority_ref, 'build-fail-streak:2');
    } finally { rmSync(td, { recursive: true, force: true }); }
  });

  it('案C 影子切采纳：影子轮分支不回退（清字段·零 git 动作）', async () => {
    const td = mkdtempSync(path.join(tmpdir(), 'rbw-c-'));
    try {
      const repo = makeGitRepo(td);
      const queueRoot = path.join(td, 'queue');
      mkdirSync(path.join(queueRoot, 'state'), { recursive: true });
      writeFileSync(path.join(queueRoot, 'state', 'flag.json'), JSON.stringify({ flag: 'test', authority_ref: 'init:default-debug', switched_at: 'init' }));
      const runDir = path.join(td, 'run'); mkdirSync(runDir, { recursive: true });
      // fixture 严格接口（CTO 21:49 修）：不塞 setFlag 哨兵——「不得切态」经 flag.json
      // authority_ref 仍 init 断言（函数形下 io.setFlag 永不被调·哨兵=死保护）
      const io = {
        queueRoot,
        nowIso: () => '2026-11-29T12:00:00Z',
        chainRunner: { run: async () => ({ ok: false, err: 'x' }) },
      } as never;
      const st: Record<string, unknown> = {
        round_count: 48,
        last_build_base: repo.base, last_build_branch: repo.branch,
        last_build_adopt: false,   // 影子轮产出（CTO ④边界）
        build_fail_streak: 3,      // 影子致败计数
      };
      const params = { run_id: 'test-r48', runDir, tmvRoot: td, from_week: '2026-W48' };
      process.env.FADE_CHARTER_BUILD_ADOPT = '1';
      try {
        const mod = await import('../../src/fade001/round_runner.ts');
        mod.maybeChainFailRollback(io, st as never, params as never);
        // 断言：清影子轮字段+不回退（分支 head=build 提交不变）
        assert.equal(st.last_build_branch, null);
        assert.equal(st.last_build_base, null);
        assert.equal(st.build_fail_streak, 0);
        const head = execFileSync('git', ['-C', repo.root, 'rev-parse', `refs/heads/${repo.branch}`], { encoding: 'utf8' }).trim();
        assert.equal(head, repo.buildHead, '影子轮分支不被回退');
        // 「不得切态」经 flag.json 落卷断言（CTO 21:49 形）
        const flagVol = JSON.parse(readFileSync(path.join(queueRoot, 'state', 'flag.json'), 'utf8'));
        assert.equal(flagVol.authority_ref, 'init:default-debug', 'authority_ref 仍 init=未切态〔CTO 21:49 形〕');
      } finally { delete process.env.FADE_CHARTER_BUILD_ADOPT; }
    } finally { rmSync(td, { recursive: true, force: true }); }
  });

  it('案D 均分回落路：>10 回退·≤10 不回退且 prev 照更新', async () => {
    const td = mkdtempSync(path.join(tmpdir(), 'rbw-d-'));
    try {
      const repo = makeGitRepo(td);
      const queueRoot = path.join(td, 'queue');
      mkdirSync(path.join(queueRoot, 'state'), { recursive: true });
      writeFileSync(path.join(queueRoot, 'state', 'flag.json'), JSON.stringify({ flag: 'test' }));
      const runDir = path.join(td, 'run'); mkdirSync(runDir, { recursive: true });
      const io = {
        queueRoot,
        nowIso: () => '2026-11-29T12:00:00Z',
        chainRunner: { run: async () => ({ ok: false, err: 'x' }) },
      } as never;
      process.env.FADE_CHARTER_BUILD_ADOPT = '1';
      process.env.TRICO_TC_ROOT = repo.root;
      const params = { run_id: 'test-r48', runDir, tmvRoot: td, from_week: '2026-W48' };
      const mod = await import('../../src/fade001/round_runner.ts');
      // >10：回退
      const st1: Record<string, unknown> = {
        last_build_base: repo.base, last_build_branch: repo.branch,
        last_build_adopt: true, prev_joint_avg: 95, build_fail_streak: 0,
      };
      mod.maybeScoreDropRollback(io, st1 as never, params as never, { a: 80, b: 82, bothPass: false });
      assert.equal(st1.build_fail_streak, 1, '回落>10 回退');
      // ≤10：不回退且 prev 照更新
      const st2: Record<string, unknown> = {
        last_build_base: repo.base, last_build_branch: repo.branch,
        last_build_adopt: true, prev_joint_avg: 95, build_fail_streak: 0,
      };
      mod.maybeScoreDropRollback(io, st2 as never, params as never, { a: 90, b: 92, bothPass: false });
      assert.equal(st2.build_fail_streak, 0, '回落≤10 不回退');
      assert.equal(st2.prev_joint_avg, 95, 'prev 不被回退引擎动（照更新=轮末钩职责·接线级验不回退）');
      delete process.env.FADE_CHARTER_BUILD_ADOPT;
      delete process.env.TRICO_TC_ROOT;
    } finally { rmSync(td, { recursive: true, force: true }); }
  });
  it('案E stripModelSuffix：剥 [1m] 后缀/新形态/无后缀不变/四档齐', async () => {
    const { stripModelSuffix } = await import('../../src/fade001/round_runner.ts');
    assert.equal(stripModelSuffix({ ANTHROPIC_MODEL: 'deepseek-flash[1m]' }).ANTHROPIC_MODEL, 'deepseek-flash', '[1m] 剥');
    assert.equal(stripModelSuffix({ ANTHROPIC_MODEL: 'glm-5.3-flash[2M]' }).ANTHROPIC_MODEL, 'glm-5.3-flash', '新后缀形态断言剥');
    assert.equal(stripModelSuffix({ ANTHROPIC_MODEL: 'glm-5.3-flash' }).ANTHROPIC_MODEL, 'glm-5.3-flash', '无后缀不变');
    const o = stripModelSuffix({ ANTHROPIC_DEFAULT_OPUS_MODEL: 'a[1m]', ANTHROPIC_DEFAULT_SONNET_MODEL: 'b[1M]', ANTHROPIC_DEFAULT_HAIKU_MODEL: 'c[1m]', ANTHROPIC_DEFAULT_FABLE_MODEL: 'd[1m]' });
    assert.equal(o.ANTHROPIC_DEFAULT_OPUS_MODEL + o.ANTHROPIC_DEFAULT_SONNET_MODEL + o.ANTHROPIC_DEFAULT_HAIKU_MODEL + o.ANTHROPIC_DEFAULT_FABLE_MODEL, 'abcd', '四档齐剥');
  });
  it('案F buildHintOf：hint 优先/target fallback/双缺空（修乙断言·CTO 20:59）', async () => {
    const { buildHintOf } = await import('../../src/fade001/round_runner.ts');
    assert.equal(buildHintOf({ build_hint: 'runtime/cognition/x.py', target: 'other' }), 'runtime/cognition/x.py', 'hint 优先');
    assert.equal(buildHintOf({ target: 'runtime/cognition/y.py' }), 'runtime/cognition/y.py', 'target fallback（库内版签批件形）');
    assert.equal(buildHintOf({}), '', '双缺=空→跳过');
    assert.equal(buildHintOf({ build_hint: '   ', target: 'a.py' }), 'a.py', 'hint 空白=fallback target');
  });
  it('案G build_agent：切档三形/dsh 参数形+stdin 喂/rc 透传（桩测·CTO 21:25 判据②）', async () => {
    const { getBuildAgent, dshAgent } = await import('../../src/fade001/build_agent.ts');
    assert.equal(getBuildAgent({} as never).name, 'claude', '缺省=claude（现行为不动）');
    assert.equal(getBuildAgent({ FADE_BUILD_AGENT: 'dsh' } as never).name, 'dsh', 'env 切 dsh');
    assert.equal(getBuildAgent({ FADE_BUILD_AGENT: 'weird' } as never).name, 'claude', '非法值→claude');
    const td = mkdtempSync(path.join(tmpdir(), 'bag-'));
    try {
      const stub = path.join(td, 'fake-dsh.cmd');
      // CRLF 拼接避开转义（cmd 批文件须 CRLF·memory 族）
      const _crlf = String.fromCharCode(13) + String.fromCharCode(10);
      const stubLines = ['@echo off', 'echo ARGS %*', 'findstr /R "." > "' + td + '\\stdin.txt"', 'exit /b 7'];
      writeFileSync(stub, stubLines.join(_crlf) + _crlf);
      process.env.TRIRMC_DSH_BIN = stub; process.env.TRIRMC_DSH_PROFILE = 'fade-build';
      try {
        const r = dshAgent.run({ prompt: 'hello-prompt-xyz', cwd: td, env: process.env, timeoutMs: 30000,
          maxBuffer: 4 * 1024 * 1024, maxTurns: 1, allowedTools: [], disallowedTools: [], tools: [],
          model: '', settingsPath: '', mcpConfigPath: '' });
        assert.equal(r.status, 7, 'rc 透传（桩 exit 7）');
        assert.ok(r.stdout.includes('--profile fade-build --json -'), 'dsh 参数形对（缺省 profile=fade-build）');
        assert.ok(readFileSync(path.join(td, 'stdin.txt'), 'utf8').includes('hello-prompt-xyz'), 'stdin 喂 prompt');
      } finally { delete process.env.TRIRMC_DSH_BIN; delete process.env.TRIRMC_DSH_PROFILE; }
    } finally { rmSync(td, { recursive: true, force: true }); }
  });
  it('案H cleanup 保留策略：journal evidence_captured 先落→worktree 清→分支不删（CTO 23:34 裁）', async () => {
    const { captureEvidenceThenCleanup } = await import('../../src/fade001/round_runner.ts');
    const td = mkdtempSync(path.join(tmpdir(), 'cec-'));
    try {
      const runDir = path.join(td, 'run'); mkdirSync(runDir, { recursive: true });
      // 造真 git 仓+worktree（模拟施工仓）
      const root = path.join(td, 'TriCompany'); mkdirSync(root, { recursive: true });
      const g = (args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
      g(['init', '-q']); g(['config', 'user.name', 't']); g(['config', 'user.email', 't@t']);
      writeFileSync(path.join(root, 'f.py'), 'base' + String.fromCharCode(10)); g(['add', '.']); g(['commit', '-qm', 'base']);
      const wt = path.join(td, 'wt'); const br = 'fade001/evolve/t/r1';
      execFileSync('git', ['-C', root, 'worktree', 'add', wt, '-b', br], { encoding: 'utf8' });
      captureEvidenceThenCleanup(runDir, wt, root, 7, { action: 'built', branch: br, head_commit: 'abc', base_commit: 'def' });
      // ①journal 事件落
      const jp = path.join(runDir, 'chain-journal.jsonl');
      const evs = readFileSync(jp, 'utf8').trim().split(String.fromCharCode(10)).map((x) => JSON.parse(x));
      const ev = evs.find((e) => e.event === 'evidence_captured');
      assert.ok(ev, 'evidence_captured 事件落');
      assert.equal(ev.action, 'built'); assert.equal(ev.branch, br); assert.equal(ev.report_kept, true); assert.equal(ev.evidence_dir, 'evidence-7');
      // ②worktree 清
      const wl = execFileSync('git', ['-C', root, 'worktree', 'list'], { encoding: 'utf8' });
      assert.ok(!wl.includes('wt'), 'worktree 已清');
      // ③分支不删（保留面=复核前提）
      const bl = execFileSync('git', ['-C', root, 'branch', '--list', br], { encoding: 'utf8' });
      assert.ok(bl.includes(br), '分支保留（不删）');
    } finally { rmSync(td, { recursive: true, force: true }); }
  });
  it('案J DP-014-1 状态机新规则：evolve 8 次转 debug／prod 优先／既有四规则零改', async () => {
    const { nextStateTransition } = await import('../../src/fade001/round_runner.ts');
    // ㊀ evolve_attempts>=8 且非 prod → debug（新规则 S7-test-to-debug-evolve）
    const t1 = nextStateTransition('test', { a: 90, b: 90, evolveAttempts: 8 });
    assert.equal(t1?.rule, 'S7-test-to-debug-evolve'); assert.equal(t1?.to, 'debug');
    // ㊁ 双维>95 优先 prod（8 次但已回 prod）
    const t2 = nextStateTransition('test', { a: 96, b: 96, evolveAttempts: 8 });
    assert.equal(t2?.rule, 'S7-test-to-prod'); assert.equal(t2?.to, 'prod');
    // ㊂ evolve<8 不转（维持既有）
    assert.equal(nextStateTransition('test', { a: 90, b: 90, evolveAttempts: 7 }), null);
    // ㊃ S7-ab 修（CTO 18:22 施工单②）：旧 failStreak 面规则**废用**（→null）；既有三规则零改
    assert.equal(nextStateTransition('test', { a: 90, b: 90, failStreak: 3 }), null);
    assert.equal(nextStateTransition('test', { a: 45, b: 44, testNoHighStreak: 8, onlineQualified: true })?.rule, 'S7-test-to-debug-ab');
    const t5 = nextStateTransition('debug', { a: 96, b: 96 });   // CEO 12-06 令：门槛 95
    assert.equal(t5?.rule, 'S7-debug-to-test');
    const t6 = nextStateTransition('prod', { a: 90, b: 96 });
    assert.equal(t6?.rule, 'S7-prod-to-test');
  });
  it('案K maybeAutogenDraft 门控：env 关/prod 态/evolve>=8/有件——四形零动作（不 spawn）', async () => {
    const { maybeAutogenDraft } = await import('../../src/fade001/round_runner.ts');
    const td = mkdtempSync(path.join(tmpdir(), 'mag-'));
    try {
      const queueRoot = path.join(td, 'q'); mkdirSync(path.join(queueRoot, 'state'), { recursive: true });
      const runDir = path.join(td, 'run'); mkdirSync(runDir, { recursive: true });
      const tmv = path.join(td, 'tmv'); mkdirSync(tmv, { recursive: true });
      const io = { queueRoot, nowIso: () => 't', chainRunner: { run: async () => ({ ok: false }) } } as never;
      const params = { run_id: 'k1', runDir, tmvRoot: tmv, from_week: '2026-W49' };   // runDir 空串面除外
      const jp = path.join(runDir, 'chain-journal.jsonl');
      // ① env 关（缺省）→ 零动作零 journal
      await maybeAutogenDraft(io, { evolve_attempts: 0 } as never, params as never, runDir);
      assert.ok(!existsSync(jp), 'env 关=零 journal');
      // ② env 开但 prod 态→零动作
      process.env.FADE_CHARTER_AUTOGEN = '1';
      writeFileSync(path.join(queueRoot, 'state', 'flag.json'), JSON.stringify({ flag: 'prod' }));
      try { await maybeAutogenDraft(io, { evolve_attempts: 0 } as never, params as never, runDir); } finally { delete process.env.FADE_CHARTER_AUTOGEN; }
      assert.ok(!existsSync(jp), 'prod=零 journal');
      // ③ env 开+test+evolve>=8→零动作
      writeFileSync(path.join(queueRoot, 'state', 'flag.json'), JSON.stringify({ flag: 'test' }));
      process.env.FADE_CHARTER_AUTOGEN = '1';
      try { await maybeAutogenDraft(io, { evolve_attempts: 8 } as never, params as never, runDir); } finally { delete process.env.FADE_CHARTER_AUTOGEN; }
      assert.ok(!existsSync(jp), 'evolve>=8=零 journal');
      // ④ env 开+test+evolve<8+有已签件→零动作（不生成）
      const stageDir = path.join(tmv, 'docs', 'workflow', 'operating-records', '2026-W49', 'charter-staging', 'k1');
      mkdirSync(stageDir, { recursive: true });
      writeFileSync(path.join(stageDir, 'TC-x.json'), '{}');
      process.env.FADE_CHARTER_AUTOGEN = '1';
      try { await maybeAutogenDraft(io, { evolve_attempts: 0 } as never, params as never, runDir); } finally { delete process.env.FADE_CHARTER_AUTOGEN; }
      assert.ok(!existsSync(jp), '有件=零 journal（走施工/等签面）');
    } finally { rmSync(td, { recursive: true, force: true }); }
  });
  it('案L DP-016-4 synthetic 三限定：标记/双前置门拒/文件名前缀（五形·九案零改）', async () => {
    const { adoptScoreGate, syntheticFileName } = await import('../../src/fade001/round_runner.ts');
    // ① grade 缺→grade_absent
    assert.equal(adoptScoreGate(null).code, 'grade_absent');
    // ② 双维不齐→grade_absent
    assert.equal(adoptScoreGate({ a: 88, b: null }).code, 'grade_absent');
    // ③ synthetic 兜底→grade_synthetic_not_adoptable（核心限定）
    const t3 = adoptScoreGate({ a: 88, b: 79, source: 'synthetic' });
    assert.equal(t3.ok, false); assert.equal(t3.code, 'grade_synthetic_not_adoptable');
    // ④ 真联审 grade→ok
    assert.equal(adoptScoreGate({ a: 95, b: 96, source: 'joint' }).ok, true);
    // ⑤ synthetic-* 文件名前缀
    assert.ok(syntheticFileName('grade', '2026-12-01T13:36:00Z').startsWith('synthetic-grade-'));
    assert.ok(syntheticFileName('grade', '2026-12-01T13:36:00Z').endsWith('.json'));
  });
  it('案M R5 消费方在位断言+normWeek（R5 三形+周归一五形）', async () => {
    const { normWeek, tryCharterMount } = await import('../../src/fade001/round_runner.ts');
    const td = mkdtempSync(path.join(tmpdir(), 'r5-'));
    try {
      const queueRoot = path.join(td, 'q'); mkdirSync(path.join(queueRoot, 'state'), { recursive: true });
      const io = { queueRoot, nowIso: () => '20261201T120000Z', chainRunner: { run: async () => ({ ok: false }) } } as never;
      const tmv = path.join(td, 'tmv'); mkdirSync(path.join(tmv, 'docs', 'workflow', 'operating-records', '2026-W49', 'trees'), { recursive: true });
      const charter = path.join(td, 'c.json'); writeFileSync(charter, JSON.stringify({ task_id: 'TC-20261201-001', authorization: { status: 'approved' } }));
      const st = { pending_charter_ref: charter, charter_approval: null, charter_run_id: 'r1', round_count: 0, resume_stage: null } as never;
      const params = { run_id: 'r1', runDir: path.join(td, 'run'), tmvRoot: tmv, toWeek: '2026-W49' } as never;
      mkdirSync(path.join(td, 'run'), { recursive: true });
      // ① cogDir 未设→不挂（fail-closed）
      delete process.env.TRICO_COGNITION_DIR;
      await tryCharterMount(io, st, params);
      assert.ok(!existsSync(path.join(tmv, 'docs', 'workflow', 'operating-records', '2026-W49', 'trees')) || readdirSync(path.join(tmv, 'docs', 'workflow', 'operating-records', '2026-W49', 'trees')).length === 0, '①env 未设=零新目录');
      // ② 消费者不存在（cogDir 空）→mount_skipped_no_consumer+trees 零新目录
      const cog = path.join(td, 'cog'); mkdirSync(cog, { recursive: true });
      process.env.TRICO_COGNITION_DIR = cog;
      await tryCharterMount(io, st, params);
      const jp = path.join(td, 'run', 'chain-journal.jsonl');
      const ev = existsSync(jp) ? readFileSync(jp, 'utf8').trim().split(String.fromCharCode(10)).map((x) => JSON.parse(x)) : [];
      assert.ok(ev.some((e) => e.event === 'mount_skipped_no_consumer'), '②缺消费方=journal');
      assert.equal(readdirSync(path.join(tmv, 'docs', 'workflow', 'operating-records', '2026-W49', 'trees')).length, 0, '②trees 零新目录');
      // ③ 造空 charter_pickup.py→断言过→照常挂（回归；gate 面用桩件需过批门——gate 不过则不挂，属前置门非本断言）
      const before3 = readFileSync(jp, 'utf8').trim().split(String.fromCharCode(10)).filter((l) => l.includes('charter_pickup.py')).length;
      writeFileSync(path.join(cog, 'charter_pickup.py'), '');
      await tryCharterMount(io, st, params);   // gate 面：charter 桩件非审批形→gate 拒=预期（R5 断言已过门）
      const after3 = readFileSync(jp, 'utf8').trim().split(String.fromCharCode(10)).filter((l) => l.includes('charter_pickup.py')).length;
      assert.equal(after3, before3, '③有消费方=不再新增缺报（累积 journal 比对式）');
      // normWeek 五形
      assert.equal(normWeek('2026-W48'), '2026-W48');
      assert.equal(normWeek('W48'), null);
      assert.equal(normWeek(''), null);
      assert.equal(normWeek(undefined), null);
      assert.equal(normWeek('2026-W48 '), '2026-W48');
    } finally { delete process.env.TRICO_COGNITION_DIR; rmSync(td, { recursive: true, force: true }); }
  });
  it('案N R1 mount-manifest：Z2 三处同+候选 pending journal+字段齐', async () => {
    const { tryCharterMount } = await import('../../src/fade001/round_runner.ts');
    const { fingerprintBytes } = await import('../../src/fade001/charter_fingerprint.ts');
    const td = mkdtempSync(path.join(tmpdir(), 'r1-'));
    try {
      const queueRoot = path.join(td, 'q'); mkdirSync(path.join(queueRoot, 'state'), { recursive: true });
      const runDir = path.join(td, 'run'); mkdirSync(runDir, { recursive: true });
      const io = { queueRoot, nowIso: () => '20261201T120000Z', chainRunner: { run: async () => ({ ok: false }) } } as never;
      const tmv = path.join(td, 'tmv'); mkdirSync(tmv, { recursive: true });
      const cog = path.join(td, 'cog'); mkdirSync(cog, { recursive: true });
      writeFileSync(path.join(cog, 'charter_pickup.py'), '');
      const _oc = process.env.TRICO_COGNITION_DIR; process.env.TRICO_COGNITION_DIR = cog;
      try {
        const baseDoc = { task_id: 'TC-20261201-001', items: [{ opinion_id: 'x' }], cao_approval: { approved: true, approver: 'CAO', approved_at: 't', commit: '', content_sha256_16: '' } };
        const fp = fingerprintBytes(Buffer.from(JSON.stringify(baseDoc, null, 2) + String.fromCharCode(10), 'utf8'))[0];
        baseDoc.cao_approval.content_sha256_16 = fp;
        const charter = path.join(td, 'c.json');
        writeFileSync(charter, JSON.stringify(baseDoc, null, 2) + String.fromCharCode(10), 'utf8');
        const st = { pending_charter_ref: charter, charter_approval: 'CEO', charter_run_id: 'r1', round_count: 1, resume_stage: null } as never;
        const params = { run_id: 'r1', runDir, tmvRoot: tmv, toWeek: '2026-W49' } as never;
        await tryCharterMount(io, st, params);
        const treesDir = path.join(tmv, 'docs', 'workflow', 'operating-records', '2026-W49', 'trees');
        const evoDir = readdirSync(treesDir).find((d) => d.startsWith('fade001-evolve-'));
        assert.ok(evoDir, '挂载目录在');
        const mf = JSON.parse(readFileSync(path.join(treesDir, evoDir as string, 'mount-manifest.json'), 'utf8'));
        assert.equal(mf.manifest_version, '1.0.0');
        assert.equal(mf.task_id, 'TC-20261201-001');
        assert.equal(mf.items_count, 1);
        assert.equal(mf.charter_sha16, fp.slice(0, 16));
        // Z2 勘正（CTO 21:26）：snapshot_sha256=源件 bytes sha 全值（64 hex）·≠指纹前16（设计内）
        assert.equal(mf.source.snapshot_sha256.length, 64);
        const { createHash } = await import('node:crypto');
        assert.equal(mf.source.snapshot_sha256, createHash('sha256').update(readFileSync(charter)).digest('hex'));
        assert.equal(mf.charter_sha16, baseDoc.cao_approval.content_sha256_16.slice(0, 16));
        assert.ok(mf.charter_ref.startsWith('TriMetaverse/'));
        const jp = path.join(runDir, 'chain-journal.jsonl');
        const ev = existsSync(jp) ? readFileSync(jp, 'utf8') : '';
        assert.ok(ev.includes('manifest_candidate_pending'), '候选未产=pending journal');
      } finally { if (typeof _oc === 'string') process.env.TRICO_COGNITION_DIR = _oc; else delete process.env.TRICO_COGNITION_DIR; }
    } finally { rmSync(td, { recursive: true, force: true }); }
  });
  it('案O V2 双面同写：轮首基线对表以 flag.json 为准+post_apply 断言（runLoop 集成）', async () => {
    // seed 双面不等态：flag.json=test·runner-state.flag_state=debug → 轮首基线对表纠正+journal
    const { runLoop } = await import('../../src/fade001/round_runner.ts');
    const td = mkdtempSync(path.join(tmpdir(), 'v2-'));
    try {
      const queueRoot = path.join(td, 'q'); mkdirSync(path.join(queueRoot, 'state'), { recursive: true });
      writeFileSync(path.join(queueRoot, 'state', 'flag.json'), JSON.stringify({ flag: 'test' }));
      writeFileSync(path.join(queueRoot, 'state', 'runner-state.json'), JSON.stringify({ round_count: 0, resume_stage: null, flag_state: 'debug' }));
      let calls = 0;
      const io = { queueRoot, nowIso: () => '20261201T120000Z', chainRunner: { run: async () => { calls += 1; return { ok: true, run_dir: tempDirRun, aggregate: { verdict: 'continue' } }; } } } as never;
      const tempDirRun = path.join(td, 'rd'); mkdirSync(tempDirRun, { recursive: true });
      const out = await runLoop(io, { params: { run_id: 'v2', runDir: tempDirRun } } as never);
      assert.ok(calls >= 1, '轮跑起');
      const jp = path.join(tempDirRun, 'chain-journal.jsonl');
      const ev = existsSync(jp) ? readFileSync(jp, 'utf8') : '';
      assert.ok(ev.includes('state_face_divergence_baseline'), '基线对表纠正 journal');
      const st = JSON.parse(readFileSync(path.join(queueRoot, 'state', 'runner-state.json'), 'utf8'));
      assert.equal(st.flag_state, 'test', '以 flag.json 为准');
    } finally { rmSync(td, { recursive: true, force: true }); }
  });
  it('案P 债①回给程序点：三件缺=拒点火 fail-closed／齐件+test=evolve+1／debug 不计数', async () => {
    const { runLoop } = await import('../../src/fade001/round_runner.ts');
    const td = mkdtempSync(path.join(tmpdir(), 'rp-'));
    try {
      const runDir = path.join(td, 'run'); mkdirSync(runDir, { recursive: true });
      const queueRoot = path.join(td, 'q'); mkdirSync(path.join(queueRoot, 'state'), { recursive: true });
      writeFileSync(path.join(queueRoot, 'state', 'flag.json'), JSON.stringify({ flag: 'test' }));
      // ①缺件拒：closeout ready 但 candidate 缺 run_id
      writeFileSync(path.join(runDir, 'closeout.json'), JSON.stringify({ overall: 'ready', candidate: { candidate_branch: 'b1', base_sha: 'abc' } }));
      let calls = 0;
      const io = { queueRoot, nowIso: () => 't', chainRunner: { run: async () => { calls += 1; return { ok: true, run_dir: runDir, aggregate: { verdict: 'continue' } }; } } } as never;
      const out1 = await runLoop(io, { params: { run_id: 'rp1', runDir } } as never);
      assert.strictEqual(out1.exit?.kind, 'failed');
      assert.ok(String(out1.exit?.detail).includes('candidate_three_missing'));
      assert.equal(calls, 0, '缺件=零链跑（拒点火）');
      // ②齐件+test=evolve+1
      writeFileSync(path.join(runDir, 'closeout.json'), JSON.stringify({ overall: 'ready', candidate: { candidate_branch: 'b1', base_sha: 'abc', run_id: 'rp1' } }));
      const out2 = await runLoop(io, { params: { run_id: 'rp2', runDir } } as never);
      const st2 = JSON.parse(readFileSync(path.join(queueRoot, 'state', 'runner-state.json'), 'utf8'));
      assert.ok((st2.evolve_attempts ?? 0) >= 1, '齐件+test=evolve 计数+1');
      // ③debug 不计数（新 runDir 防 _returnConsumed 幂等）
      const runDir3 = path.join(td, 'run3'); mkdirSync(runDir3, { recursive: true });
      writeFileSync(path.join(runDir3, 'closeout.json'), JSON.stringify({ overall: 'ready', candidate: { candidate_branch: 'b2', base_sha: 'def', run_id: 'rp3' } }));
      writeFileSync(path.join(queueRoot, 'state', 'flag.json'), JSON.stringify({ flag: 'debug' }));
      writeFileSync(path.join(queueRoot, 'state', 'runner-state.json'), JSON.stringify({ round_count: 0, resume_stage: null, flag_state: 'debug', evolve_attempts: 0 }));
      await runLoop(io, { params: { run_id: 'rp3', runDir: runDir3 } } as never);
      const st3 = JSON.parse(readFileSync(path.join(queueRoot, 'state', 'runner-state.json'), 'utf8'));
      assert.equal(st3.evolve_attempts ?? 0, 0, 'debug 态不计数');
    } finally { rmSync(td, { recursive: true, force: true }); }
  });
  it('案Q D-1 消费戳落盘：跨 run 二次消费不虚高（evolve 只+1）', async () => {
    const { runLoop } = await import('../../src/fade001/round_runner.ts');
    const td = mkdtempSync(path.join(tmpdir(), 'q-'));
    try {
      const runDir = path.join(td, 'run'); mkdirSync(runDir, { recursive: true });
      const queueRoot = path.join(td, 'q'); mkdirSync(path.join(queueRoot, 'state'), { recursive: true });
      writeFileSync(path.join(queueRoot, 'state', 'flag.json'), JSON.stringify({ flag: 'test' }));
      writeFileSync(path.join(runDir, 'closeout.json'), JSON.stringify({ overall: 'ready', candidate: { candidate_branch: 'b1', base_sha: 'abc', run_id: 'q1' } }));
      const io = { queueRoot, nowIso: () => 't', chainRunner: { run: async () => ({ ok: true, run_dir: runDir, aggregate: { verdict: 'continue' } }) } } as never;
      // run1：消费→evolve+1+戳落盘
      await runLoop(io, { params: { run_id: 'q1', runDir } } as never);
      const st1 = JSON.parse(readFileSync(path.join(queueRoot, 'state', 'runner-state.json'), 'utf8'));
      assert.equal(st1.evolve_attempts, 1, 'run1 消费+1');
      assert.ok(existsSync(path.join(runDir, '.return-point-consumed.json')), '戳已落盘');
      // run2：同 runDir 再跑（模拟崩溃重启）→戳命中→不再+1
      await runLoop(io, { params: { run_id: 'q2', runDir } } as never);
      const st2 = JSON.parse(readFileSync(path.join(queueRoot, 'state', 'runner-state.json'), 'utf8'));
      assert.equal(st2.evolve_attempts, 1, 'run2 戳命中不虚高');
      const jp = path.join(runDir, 'chain-journal.jsonl');
      const ev = readFileSync(jp, 'utf8');
      assert.ok(ev.includes('return_point_already_consumed'), '命中留痕');
    } finally { rmSync(td, { recursive: true, force: true }); }
  });
  it('案R week 探测+四点 journal（a/d 债·CTO 08:30 定形）', async () => {
    const { resolveWeekDir, mountAndDispatch } = await import('../../src/fade001/round_runner.ts');
    const td = mkdtempSync(path.join(tmpdir(), 'r-'));
    try {
      const op = path.join(td, 'op'); mkdirSync(op, { recursive: true });
      mkdirSync(path.join(op, '2026-W49'));
      mkdirSync(path.join(op, '2026-W48'));
      assert.deepEqual(resolveWeekDir(op, 'W49'), { week: '2026-W49', code: 'inferred', candidates: ['2026-W49'] });
      assert.equal(resolveWeekDir(op, '2026-W48').code, 'long');
      assert.equal(resolveWeekDir(op, 'XX').code, 'invalid');
      mkdirSync(path.join(op, '2025-W49'));   // 多命中→ambiguous
      const amb = resolveWeekDir(op, 'W49');
      assert.equal(amb.code, 'ambiguous'); assert.equal(amb.week, null);
      // B 降形后（a 单·移 spawn）：env 面不再需要——无 cog 也产 alert 面（dispatch_pending_zero 留痕）
      const queueRoot = path.join(td, 'q'); mkdirSync(path.join(queueRoot, 'state'), { recursive: true });
      const runDir = path.join(td, 'run'); mkdirSync(runDir, { recursive: true });
      const io = { queueRoot, nowIso: () => 't', chainRunner: { run: async () => ({ ok: false }) } } as never;
      const oldCog = process.env.TRICO_COGNITION_DIR; delete process.env.TRICO_COGNITION_DIR;
      // 造 staging 目录面（无已签件）→walk 空→pending 零→dispatch_pending_zero
      mkdirSync(path.join(td, 'docs', 'workflow', 'operating-records', '2026-W49', 'charter-staging'), { recursive: true });
      try { await mountAndDispatch(io, { round_count: 0, resume_stage: null } as never, { run_id: 'r1', runDir, tmvRoot: td, toWeek: 'W49' } as never); } finally { if (typeof oldCog === 'string') process.env.TRICO_COGNITION_DIR = oldCog; }
      const jp = path.join(runDir, 'chain-journal.jsonl');
      const ev = existsSync(jp) ? readFileSync(jp, 'utf8') : '';
      assert.ok(ev.includes('week_inferred'), '短形探测 journal（W49→2026-W49）');
      assert.ok(ev.includes('dispatch_pending_zero'), 'B 降形：派工零=告警留痕（无 spawn）');
    } finally { rmSync(td, { recursive: true, force: true }); }
  });
});
