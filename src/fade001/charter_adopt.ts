// ── charter_adopt：采纳动作本体（DP-013·CEO 22:07 亲令·任务书 TC-20261130-004 r1.7）──
// 技术锚=CTO 骨架 v4（cto-adoption-action-skeleton-20261130.md）：
//   A merge 主形（真生效·真可回退）+ B tag 审计锚（pre-adopt/adopted 两枚）；
//   发起权=CTO 显式（候选 built 不自动）；采纳≠部署（推远端=SDE 显式步另线·不入首版）；
//   采纳≠合入主干发起（合入实际发起=本地 CTO 显式〔DP-013 边界〕——本件=动作本体）。
//
// AC 全谱（任务书三 item）：
//   · 双前置 fail-closed：grade.a/b 非 null（runDir/joint-review.json→computeJointGrade）
//     ∧ COS 验收卷在树（--acceptance-ref 路径断言·缺一拒·退因码可判）
//   · target 主形钉 dev：--target dev=charter_adopted（真采纳）；--target adopted=仅显式
//     例外（journal 事件分列 charter_staged·不得标「采纳完成」）
//   · 动作序：pre-adopt tag 打候选顶 → git merge --no-ff 候选 → 冲突即停不自动解（候选
//     保留）→ adopted tag 打 merge 顶 → journal 一条（失败也记）
//   · merge commit 构造即带 CTO-Signoff+COS-Acceptance 双 trailer（DP-007 门交互·observe
//     期即带习惯先立）；推远端不入首版
//   · 并发锁（CTO v3 定形）：<target 仓>/.git/adopt.<target>.lock 跨 run 互斥（存在即拒
//     第二采纳）；锁成/败均释放并 journal 留痕
//   · journal 两时点字段：adopted_at+pushed_at（初 null·推后回填——COS 按两时点判超期）
//   · DP-013-3 失败两级报法+升级机械判据：门缺→报 COS+CTO（可即刻补门）；冲突/并行改动
//     →报 CTO+COS（候选保留）；同一候选连续 2 次失败或阻塞超 1 工作日→升级 BOD 转 CEO
//     （journal adopt_fail_count 计数面）
// 动作对象仓=TriCompany（首版单仓·v4 §三.5——施工基座）；本件代码住 TriRMC 运行器仓
// （命令/merge/tag/journal 本体面）。
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, statSync, appendFileSync } from 'node:fs';
import path from 'node:path';
import { computeJointGrade, type JointGrade } from './round_runner.js';

export interface AdoptOptions {
  /** 候选分支 ref（fade001/evolve/<run>/<r> 形）。 */
  candidate: string;
  /** 运行 id（journal 面载）。 */
  runId: string;
  /** 目标分支（主形钉 dev；adopted=显式例外·事件分列 charter_staged）。 */
  target: 'dev' | 'adopted';
  /** COS 验收卷路径（双前置②·fail-closed 断言存在+非空）。 */
  acceptanceRef: string;
  /** CTO 签认卷 commit sha（CTO-Signoff trailer 值·fail-closed）。 */
  ctoSignoffSha: string;
  /** 运行目录（grade 卷面 joint-review.json 读取域+journal 面）。 */
  runDir: string;
  /** 动作对象仓根（TriCompany 检出·首版单仓）。 */
  targetRepoRoot: string;
  /** dry-run：全前置+锁+tag 计划面走查零落盘。 */
  dryRun?: boolean;
}

export interface AdoptResult {
  ok: boolean;
  /** 因码（dual_gate_missing/grade_absent/acceptance_missing/lock_busy/merge_conflict/…）。 */
  code?: string;
  detail: string;
  mergeCommit?: string;
  preTag?: string;
  adoptedTag?: string;
  /** 失败报法面（DP-013-3 两级）：notify= ['cos','cto'] 门缺／['cto','cos'] 冲突·upgrade=true=机械判据触发。 */
  notify?: string[];
  upgrade?: boolean;
}

/** git 面助手（sync·零 shell 注入——参数数组形）。
 *  身份 probe 兜底：仓 config 缺 user.email（fresh tmp 仓/白盒面）→commit 类动作（merge/tag）
 *  自动加 -c 身份兜底（fail-loud 于 identity fatal 误判 conflict 面）；仓 config 在=尊重
 *  （零覆盖生产署名面——TriMMC Orchestrator 署名谱系）。 */
function identityArgs(repoRoot: string): string[] {
  // 每仓每调用实勘（零模块缓存——跨仓 probe 结果错面避让）
  const probe = spawnSync('git', ['-C', repoRoot, 'config', 'user.email'], { encoding: 'utf8', timeout: 10_000 });
  if (probe.status !== 0 || !(probe.stdout ?? '').trim()) {
    return ['-c', 'user.email=fleet@tri.company', '-c', 'user.name=fleet'];
  }
  return [];
}
function git(repoRoot: string, args: string[]): { status: number; stdout: string; stderr: string } {
  const commitFace = args.some((a) => a === 'merge' || a === 'commit' || a === 'tag');
  const extra = commitFace ? identityArgs(repoRoot) : [];
  const r = spawnSync('git', ['-C', repoRoot, ...extra, ...args], { encoding: 'utf8', timeout: 120_000 });
  return { status: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

/** 读 runDir/joint-review.json → grade（双前置①面）。 */
export function readAdoptGrade(runDir: string): { grade: JointGrade; gradeAbsent: boolean } {
  try {
    const jr = JSON.parse(readFileSync(path.join(runDir, 'joint-review.json'), 'utf8'));
    const grade = computeJointGrade(jr);
    const absent = grade.a === null || grade.b === null;
    return { grade, gradeAbsent: absent };
  } catch {
    return { grade: { a: null, b: null, bothPass: false }, gradeAbsent: true };
  }
}

/** 候选失败计数（DP-013-3 升级机械判据：同候选连续 2 次=升级面·journal 计数域）。 */
function bumpFailCount(targetRepoRoot: string, candidate: string): number {
  const p = path.join(targetRepoRoot, '.git', `adopt-fail.${candidate.replace(/\//g, '_')}.count`);
  let n = 0;
  try { n = parseInt(readFileSync(p, 'utf-8').trim(), 10) || 0; } catch { n = 0; }
  n += 1;
  writeFileSync(p, String(n), 'utf-8');
  return n;
}

function clearFailCount(targetRepoRoot: string, candidate: string): void {
  try { writeFileSync(path.join(targetRepoRoot, '.git', `adopt-fail.${candidate.replace(/\//g, '_')}.count`), '0', 'utf-8'); } catch { /* 计数面零阻断 */ }
}

/**
 * 采纳动作本体（DP-013 三 item 一体面·fail-closed 全程零自动解）。
 * journal 面=runDir/adopt-journal.jsonl（事件 charter_adopted/charter_staged/
 * charter_adopt_failed/charter_adopt_lock_busy——失败也记·两时点字段 adopted_at/
 * pushed_at 初 null）。
 */
export async function charterAdopt(opts: AdoptOptions): Promise<AdoptResult> {
  const { candidate, runId, target, acceptanceRef, ctoSignoffSha, runDir, targetRepoRoot } = opts;
  const dryRun = opts.dryRun === true;
  const journal = (entry: Record<string, unknown>): void => {
    if (dryRun) return;
    try {
      const line = JSON.stringify({ ts: new Date().toISOString(), run_id: runId, candidate, target, ...entry })
        + String.fromCharCode(10);
      appendFileSync(path.join(runDir, 'adopt-journal.jsonl'), line, { flag: 'a', encoding: 'utf8' });
    } catch { /* journal 零阻断 */ }
  };

  // ── 双前置 fail-closed（DP-013-1·退因码可判）──
  // ① grade.a/b 非 null（评分在位——runDir/joint-review.json 面实读）
  const { grade, gradeAbsent } = readAdoptGrade(runDir);
  if (gradeAbsent || grade.a === null || grade.b === null) {
    journal({ event: 'charter_adopt_failed', code: 'grade_absent', notify: ['cos', 'cto'],
      adopted_at: null, pushed_at: null });
    const n = dryRun ? 0 : bumpFailCount(targetRepoRoot, candidate);
    const upgrade = n >= 2;
    return { ok: false, code: 'grade_absent', notify: ['cos', 'cto'], upgrade,
      detail: `评分缺席（grade.a/b null）——报 COS+CTO 可即刻补门${upgrade ? '·连续 2 次=升级 BOD 转 CEO（机械判据）' : ''}` };
  }
  // ② COS 验收卷在树（路径断言·存在+非空）
  let accSha = '';
  try {
    const stt = statSync(acceptanceRef);
    if (!stt.isFile() || stt.size === 0) throw new Error('missing-or-empty');
    const blob = git(targetRepoRoot, ['hash-object', acceptanceRef]);
    accSha = blob.stdout.trim() || acceptanceRef;   // 仓外卷=路径自证形（仓内=blob sha）
  } catch {
    journal({ event: 'charter_adopt_failed', code: 'acceptance_missing', notify: ['cos', 'cto'],
      adopted_at: null, pushed_at: null });
    const n = dryRun ? 0 : bumpFailCount(targetRepoRoot, candidate);
    const upgrade = n >= 2;
    return { ok: false, code: 'acceptance_missing', notify: ['cos', 'cto'], upgrade,
      detail: `COS 验收卷不在/空（${acceptanceRef}）——报 COS+CTO 可即刻补门${upgrade ? '·连续 2 次=升级 BOD 转 CEO' : ''}` };
  }
  if (!ctoSignoffSha || !ctoSignoffSha.trim()) {
    journal({ event: 'charter_adopt_failed', code: 'signoff_missing', notify: ['cto', 'cos'],
      adopted_at: null, pushed_at: null });
    return { ok: false, code: 'signoff_missing', notify: ['cto', 'cos'],
      detail: 'CTO-Signoff sha 缺（DP-007 门面构造即带）——报 CTO+COS' };
  }

  // ── 并发锁（CTO v3 定形·跨 run 互斥）──
  const lockPath = path.join(targetRepoRoot, '.git', `adopt.${target}.lock`);
  if (!dryRun) {
    if (existsSync(lockPath)) {
      journal({ event: 'charter_adopt_lock_busy', code: 'lock_busy', notify: ['cto', 'cos'],
        adopted_at: null, pushed_at: null, lock: lockPath });
      return { ok: false, code: 'lock_busy', notify: ['cto', 'cos'],
        detail: `并发锁在（${lockPath}·同刻在途采纳 ≤1）——拒第二采纳` };
    }
    writeFileSync(lockPath, `${candidate}@${new Date().toISOString()}`, 'utf-8');
  }

  try {
    // ── 前置②：target 分支在 + 候选分支在 ──
    const tgtChk = git(targetRepoRoot, ['rev-parse', '--verify', `refs/heads/${target}`]);
    if (tgtChk.status !== 0) {
      if (target !== 'adopted') {
        return { ok: false, code: 'target_missing', notify: ['cto', 'cos'], detail: `目标分支 ${target} 不存在` };
      }
      // adopted 归档分支自举（首采纳面·自 dev 建——charter_staged 语义=归档待合并）
      const cb = git(targetRepoRoot, ['checkout', '-b', target]);
      if (cb.status !== 0) return { ok: false, code: 'target_missing', notify: ['cto', 'cos'], detail: `adopted 分支自举失败：${cb.stderr.slice(-160)}` };
    }
    const candChk = git(targetRepoRoot, ['rev-parse', '--verify', `refs/heads/${candidate}`]);
    if (candChk.status !== 0) {
      return { ok: false, code: 'candidate_missing', notify: ['cto', 'cos'], detail: `候选分支 ${candidate} 不存在` };
    }

    // ── dry-run 出口（前置+锁面走查毕·零落盘）──
    if (dryRun) {
      return { ok: true, detail: `dry-run：双前置齐+锁面空闲——将 merge ${candidate}→${target}（--no-ff·双 trailer）` };
    }

    // ── 检出面=target（merge=当前分支行为面——dev 主形即主检出现态·adopted 需检出）──
    const cur = git(targetRepoRoot, ['branch', '--show-current']).stdout.trim();
    if (cur !== target) {
      const co = git(targetRepoRoot, ['checkout', target]);
      if (co.status !== 0) return { ok: false, code: 'checkout_failed', notify: ['cto', 'cos'], detail: `检出 ${target} 失败：${co.stderr.slice(-160)}` };
    }

    // ── pre-adopt tag（审计锚·候选顶）——幂等面：同候选重试形 tag 已在且指向候选顶=复用
    const preTag = `pre-adopt/${runId}/${candidate.replace(/\//g, '_')}`;
    const pre = git(targetRepoRoot, ['tag', preTag, candidate]);
    if (pre.status !== 0) {
      const chkTag = git(targetRepoRoot, ['rev-parse', `refs/tags/${preTag}`]);
      const candTop = git(targetRepoRoot, ['rev-parse', candidate]);
      const idempotent = chkTag.status === 0 && chkTag.stdout.trim() === candTop.stdout.trim();
      if (!idempotent) return { ok: false, code: 'pretag_failed', notify: ['cto', 'cos'], detail: `pre-adopt tag 失败：${pre.stderr.slice(-160)}` };
    }

    // ── merge --no-ff（构造即带双 trailer·冲突即停不自动解）──
    const msg =
      `merge ${candidate} → ${target}（DP-013 采纳动作·run=${runId}）\n\n` +
      `CTO-Signoff: ${ctoSignoffSha}\n` +
      `COS-Acceptance: ${accSha}\n`;
    const mg = git(targetRepoRoot, ['merge', '--no-ff', '-m', msg, candidate]);
    if (mg.status !== 0) {
      // 判面精化：真冲突=MERGE_HEAD 在（冲突态挂起）→abort+清单+候选保留；
      // 非 conflict fatal（如 identity 面）=merge_failed 原样报 stderr 尾段（不误标 conflict）
      const mh = git(targetRepoRoot, ['rev-parse', '--verify', 'MERGE_HEAD']);
      if (mh.status === 0) {
        const conflicted = git(targetRepoRoot, ['diff', '--name-only', '--diff-filter=U']).stdout.trim().split('\n').filter(Boolean);
        git(targetRepoRoot, ['merge', '--abort']);   // 停=abort 回 pre-merge 态（候选分支保留不动）
        journal({ event: 'charter_adopt_failed', code: 'merge_conflict',
          conflicted_files: conflicted, notify: ['cto', 'cos'], adopted_at: null, pushed_at: null });
        const n = bumpFailCount(targetRepoRoot, candidate);
        const upgrade = n >= 2;
        return { ok: false, code: 'merge_conflict', notify: ['cto', 'cos'], upgrade,
          detail: `merge 冲突即停（候选保留·${conflicted.length} 文件冲突）${upgrade ? '·连续 2 次=升级 BOD 转 CEO' : ''}` };
      }
      journal({ event: 'charter_adopt_failed', code: 'merge_failed', notify: ['cto', 'cos'],
        stderr_tail: (mg.stderr || '').slice(-200), adopted_at: null, pushed_at: null });
      return { ok: false, code: 'merge_failed', notify: ['cto', 'cos'],
        detail: `merge 发起失败（非冲突）：${(mg.stderr || '').slice(-160)}` };
    }
    const mergeCommit = git(targetRepoRoot, ['rev-parse', 'HEAD']).stdout.trim();

    // ── adopted tag（审计锚·merge 顶）──
    const adoptedTag = `adopted/${runId}/${target}`;
    const ad = git(targetRepoRoot, ['tag', adoptedTag, mergeCommit]);
    if (ad.status !== 0) return { ok: false, code: 'adoptedtag_failed', notify: ['cto', 'cos'], detail: `adopted tag 失败：${ad.stderr.slice(-160)}` };

    // ── journal（事件分列+两时点字段）──
    const staged = target === 'adopted';
    journal({ event: staged ? 'charter_staged' : 'charter_adopted',
      merge_commit: mergeCommit, pre_tag: preTag, adopted_tag: adoptedTag,
      gate_readings: { grade_a: grade.a, grade_b: grade.b },
      acceptance: accSha, cto_signoff: ctoSignoffSha,
      adopted_at: new Date().toISOString(), pushed_at: null,   // 推远端=SDE 显式步另线（初 null·推后回填）
      note: staged ? 'adopted 归档·语义=候选已归档待合并（不得标「采纳完成」）' : '' });
    clearFailCount(targetRepoRoot, candidate);
    return { ok: true, detail: `采纳动作毕（${candidate}→${target}·${staged ? 'charter_staged 归档形' : 'charter_adopted 真采纳'}·推远端=SDE 显式步另线）`,
      mergeCommit, preTag, adoptedTag };
  } finally {
    // 主锁成/败均释放（journal 留痕面=锁文件删除即释放·锁存在期=互斥窗）
    if (!dryRun && existsSync(lockPath)) {
      try { writeFileSync(path.join(runDir, 'adopt.lock'), 'released', 'utf-8'); } catch { /* run 级痕迹面 */ }
      const rm = spawnSync('rm', ['-f', lockPath], { timeout: 10_000 });
      journal({ event: 'adopt_lock_released', lock: lockPath, rm_rc: rm.status ?? 1 });
    }
  }
}
