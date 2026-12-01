#!/usr/bin/env node
// ── charter_adopt CLI 薄壳（DP-013·charter_adopt 本体命令面·照 charter_build_cli 形）──
// 命令形（CTO v4 §三.8）：charter_adopt --candidate <ref> --run-id <id> --target dev|adopted
//   --acceptance-ref <path> --cto-signoff <sha> --run-dir <dir> --repo <TriCompany 检出根>
//   [--dry-run]
// 发起权=CTO 显式（候选 built 不自动·CPO §四.2 定谳）——本 CLI=显式命令面。
import { charterAdopt } from './charter_adopt.js';
import { existsSync } from 'node:fs';

const argv = process.argv.slice(2);
const arg = (k: string) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : undefined; };
const has = (k: string) => argv.includes(`--${k}`);

const candidate = arg('candidate') ?? '';
const runId = arg('run-id') ?? '';
const target = (arg('target') ?? 'dev') as 'dev' | 'adopted';
const acceptanceRef = arg('acceptance-ref') ?? '';
const ctoSignoffSha = arg('cto-signoff') ?? '';
const runDir = arg('run-dir') ?? '';
const repo = arg('repo') ?? '';
const dryRun = has('dry-run');

const usage = () => console.error(
  'usage: charter_adopt_cli --candidate <ref> --run-id <id> --target dev|adopted '
  + '--acceptance-ref <cos卷路径> --cto-signoff <sha> --run-dir <dir> --repo <TriCompany根> [--dry-run]');
if (!candidate || !runId || !acceptanceRef || !ctoSignoffSha || !runDir || !repo) { usage(); process.exit(2); }
if (target !== 'dev' && target !== 'adopted') { console.error(`--target 值域=dev|adopted（got ${target}）`); process.exit(2); }
if (!existsSync(repo)) { console.error('--repo 不存在'); process.exit(2); }

void charterAdopt({
  candidate, runId, target, acceptanceRef, ctoSignoffSha, runDir, targetRepoRoot: repo, dryRun,
}).then((r) => {
  console.log(JSON.stringify(r, null, 1));
  process.exit(r.ok ? 0 : r.code === 'merge_conflict' ? 4 : r.code === 'lock_busy' ? 5 : 3);
}).catch((err) => {
  console.error('charter_adopt:', err instanceof Error ? err.message : err);
  process.exit(1);
});
