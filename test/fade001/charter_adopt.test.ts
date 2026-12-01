// ── DP-013 charter_adopt 白盒族（notice-161·TC-20261130-004 三 item·node:test 形）──
// fixture=tmp git 仓（init -b dev+候选分支+验收卷）——本机可验（git merge 无环境依赖
// ·不涉 dsh/CLI 面·v4 §五）。覆盖：双前置各缺拒退因码/齐→merge+双 tag+journal+双
// trailer/冲突即停候选保留/并发锁/charter_staged 分列/升级判据连续 2 次。
import { test, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { charterAdopt, readAdoptGrade } from '../../src/fade001/charter_adopt.js';

const G = (repo: string, args: string[], extra: string[] = []) =>
  execFileSync('git', ['-C', repo, ...extra, ...args], { encoding: 'utf8' });

/** tmp git 仓 fixture：dev 分支（base 文件）+候选分支（cand 文件）+验收卷+grade 卷。 */
function fixture(opts: { conflict?: boolean } = {}) {
  const repo = mkdtempSync(path.join(tmpdir(), 'dp013-repo-'));
  const runDir = mkdtempSync(path.join(tmpdir(), 'dp013-run-'));
  const IDENTITY = ['-c', 'user.email=fleet@tri.company', '-c', 'user.name=fleet'];
  G(repo, ['init', '-b', 'dev'], IDENTITY);
  writeFileSync(path.join(repo, 'base.txt'), 'base\n');
  G(repo, ['add', '.'], IDENTITY);
  G(repo, ['commit', '-m', 'init dev'], IDENTITY);
  G(repo, ['checkout', '-b', 'fade001/evolve/dp013/r52'], IDENTITY);
  writeFileSync(path.join(repo, 'cand.txt'), 'candidate change\n');
  if (opts.conflict) writeFileSync(path.join(repo, 'base.txt'), 'candidate-side-conflict\n');
  G(repo, ['add', '.'], IDENTITY);
  G(repo, ['commit', '-m', 'feat: candidate'], IDENTITY);
  G(repo, ['checkout', 'dev'], IDENTITY);
  if (opts.conflict) writeFileSync(path.join(repo, 'base.txt'), 'dev-side-conflict\n');
  if (opts.conflict) { G(repo, ['add', '.'], IDENTITY); G(repo, ['commit', '-m', 'dev side edit'], IDENTITY); }
  const acceptance = path.join(repo, 'cos-acceptance-dp013.md');
  writeFileSync(acceptance, '# COS 验收卷（fixture）\n');
  // grade 卷（双前置①）：A/B 双非空
  writeFileSync(path.join(runDir, 'joint-review.json'), JSON.stringify({ seat_means: { a: 96, b: 96 } }), 'utf-8');
  return { repo, runDir, acceptance };
}

function baseOpts(repo: string, runDir: string, acceptance: string) {
  return {
    candidate: 'fade001/evolve/dp013/r52', runId: 'dp013', target: 'dev' as const,
    acceptanceRef: acceptance, ctoSignoffSha: 'ctosign1234567890', runDir, targetRepoRoot: repo,
  };
}

describe('DP-013-1 双前置 fail-closed', () => {
  it('grade 缺（卷零/缺双值）→拒·code=grade_absent·notify=[cos,cto]', async () => {
    const { repo, runDir, acceptance } = fixture();
    try {
      // 坏 grade 卷（a/b 缺）
      writeFileSync(path.join(runDir, 'joint-review.json'), '{"x":1}', 'utf-8');
      const r = await charterAdopt({ ...baseOpts(repo, runDir, acceptance) });
      assert.equal(r.ok, false);
      assert.equal(r.code, 'grade_absent');
      assert.deepEqual(r.notify, ['cos', 'cto']);
    } finally { rmSync(repo, { recursive: true, force: true }); rmSync(runDir, { recursive: true, force: true }); }
  });

  it('验收卷缺→拒·code=acceptance_missing', async () => {
    const { repo, runDir } = fixture();
    try {
      const r = await charterAdopt({ ...baseOpts(repo, runDir, '/no-such-acceptance.md') });
      assert.equal(r.ok, false);
      assert.equal(r.code, 'acceptance_missing');
    } finally { rmSync(repo, { recursive: true, force: true }); rmSync(runDir, { recursive: true, force: true }); }
  });

  it('CTO-Signoff sha 缺→拒·code=signoff_missing·notify=[cto,cos]', async () => {
    const { repo, runDir, acceptance } = fixture();
    try {
      const o = baseOpts(repo, runDir, acceptance);
      const r = await charterAdopt({ ...o, ctoSignoffSha: '' });
      assert.equal(r.ok, false);
      assert.equal(r.code, 'signoff_missing');
      assert.deepEqual(r.notify, ['cto', 'cos']);
    } finally { rmSync(repo, { recursive: true, force: true }); rmSync(runDir, { recursive: true, force: true }); }
  });

  it('双前置齐+dry-run→ok（零落盘走查形）', async () => {
    const { repo, runDir, acceptance } = fixture();
    try {
      const r = await charterAdopt({ ...baseOpts(repo, runDir, acceptance), dryRun: true });
      assert.equal(r.ok, true);
      assert.ok(!existsSync(path.join(repo, '.git', 'adopt.dev.lock')), 'dry-run 零锁面');
      assert.ok(!existsSync(path.join(runDir, 'adopt-journal.jsonl')), 'dry-run 零 journal');
    } finally { rmSync(repo, { recursive: true, force: true }); rmSync(runDir, { recursive: true, force: true }); }
  });
});

describe('DP-013-2 merge+tag+journal 动作序', () => {
  it('齐→merge --no-ff+pre-adopt/adopted 双 tag+journal charter_adopted+双 trailer 面载', async () => {
    const { repo, runDir, acceptance } = fixture();
    try {
      const r = await charterAdopt(baseOpts(repo, runDir, acceptance));
      assert.equal(r.ok, true, r.detail);
      assert.ok(r.mergeCommit);
      assert.match(r.preTag ?? '', /^pre-adopt\/dp013\//);
      assert.match(r.adoptedTag ?? '', /^adopted\/dp013\/dev$/);
      // 双 tag 对表
      assert.equal(G(repo, ['rev-parse', `refs/tags/${r.preTag}`]).trim(), G(repo, ['rev-parse', 'fade001/evolve/dp013/r52']).trim());
      assert.equal(G(repo, ['rev-parse', `refs/tags/${r.adoptedTag}`]).trim(), r.mergeCommit);
      // merge commit 双 trailer 面载（DP-007 构造即带）
      const msg = G(repo, ['log', '-1', '--format=%B', r.mergeCommit]);
      assert.match(msg, /CTO-Signoff: ctosign1234567890/);
      assert.match(msg, /COS-Acceptance: /);
      // journal 两时点字段（pushed_at 初 null）
      const jl = readFileSync(path.join(runDir, 'adopt-journal.jsonl'), 'utf8').trim().split('\n');
      const hit = jl.map((l) => JSON.parse(l)).find((e) => e.event === 'charter_adopted');
      assert.ok(hit, 'journal charter_adopted');
      assert.equal(hit.pushed_at, null, 'pushed_at 初 null（推远端=SDE 显式步另线）');
      assert.ok(hit.adopted_at);
      // 锁释放
      assert.ok(!existsSync(path.join(repo, '.git', 'adopt.dev.lock')), '锁成/败均释放');
    } finally { rmSync(repo, { recursive: true, force: true }); rmSync(runDir, { recursive: true, force: true }); }
  });

  it('--target adopted→journal 事件分列 charter_staged（不得标采纳完成）', async () => {
    const { repo, runDir, acceptance } = fixture();
    try {
      const o = baseOpts(repo, runDir, acceptance);
      const r = await charterAdopt({ ...o, target: 'adopted' });
      assert.equal(r.ok, true);
      const jl = readFileSync(path.join(runDir, 'adopt-journal.jsonl'), 'utf8').trim().split('\n');
      const hit = jl.map((l) => JSON.parse(l)).find((e) => e.event === 'charter_staged');
      assert.ok(hit, '事件分列=charter_staged');
      assert.ok(!jl.some((l) => l.includes('charter_adopted"')), '零 charter_adopted 混装');
    } finally { rmSync(repo, { recursive: true, force: true }); rmSync(runDir, { recursive: true, force: true }); }
  });

  it('冲突即停不自动解——候选保留+journal charter_adopt_failed+conflicted 清单', async () => {
    const { repo, runDir, acceptance } = fixture({ conflict: true });
    try {
      const r = await charterAdopt(baseOpts(repo, runDir, acceptance));
      assert.equal(r.ok, false);
      assert.equal(r.code, 'merge_conflict');
      assert.deepEqual(r.notify, ['cto', 'cos']);
      // 候选保留（分支仍在·零丢失）——execFileSync 直返 stdout（缺=抛）
      let candTop = '';
      try { candTop = G(repo, ['rev-parse', '--verify', 'refs/heads/fade001/evolve/dp013/r52']); }
      catch { assert.fail('候选分支零在（失败不丢面破）'); }
      assert.ok(candTop.trim().length >= 40, '候选顶 sha 面');
      // merge abort 后 dev 回 pre-merge 态（冲突不残留）
      const status = G(repo, ['status', '--porcelain']);
      assert.ok(!status.includes('UU'), '冲突不残留（abort 面）');
      // 失败也 journal
      const jl = readFileSync(path.join(runDir, 'adopt-journal.jsonl'), 'utf8').trim().split('\n');
      assert.ok(jl.some((l) => l.includes('charter_adopt_failed')), '失败也 journal');
    } finally { rmSync(repo, { recursive: true, force: true }); rmSync(runDir, { recursive: true, force: true }); }
  });

  it('并发锁——第二采纳拒 lock_busy（跨 run 互斥）', async () => {
    const { repo, runDir, acceptance } = fixture();
    try {
      // 手工落锁（模拟在途采纳）
      writeFileSync(path.join(repo, '.git', 'adopt.dev.lock'), 'busy-fixture', 'utf-8');
      const r = await charterAdopt(baseOpts(repo, runDir, acceptance));
      assert.equal(r.ok, false);
      assert.equal(r.code, 'lock_busy');
      assert.equal((r.detail ?? '').includes('同刻在途采纳'), true);
    } finally { rmSync(repo, { recursive: true, force: true }); rmSync(runDir, { recursive: true, force: true }); }
  });
});

describe('DP-013-3 失败两级报法+升级机械判据', () => {
  it('同候选连续 2 次失败→upgrade=true（BOD 转 CEO 机械判据触发）', async () => {
    const { repo, runDir } = fixture();
    try {
      const o = baseOpts(repo, runDir, '/no-such-acceptance.md');   // 门缺形（acceptance missing）
      const r1 = await charterAdopt(o);
      assert.equal(r1.upgrade, false, '首败=未触发');
      const r2 = await charterAdopt(o);
      assert.equal(r2.upgrade, true, '连续 2 次=升级判据触发（BOD 转 CEO）');
      // 候选失败不丢（候选分支仍在）
      let candTop2 = '';
      try { candTop2 = G(repo, ['rev-parse', '--verify', 'refs/heads/fade001/evolve/dp013/r52']); }
      catch { assert.fail('候选分支零在（失败不丢面破）'); }
      assert.ok(candTop2.trim().length >= 40);
    } finally { rmSync(repo, { recursive: true, force: true }); rmSync(runDir, { recursive: true, force: true }); }
  });
});
