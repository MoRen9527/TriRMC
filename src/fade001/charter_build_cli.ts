// DP-057b 循环外命令行入口（CTO 输入二·双入口之二·CEO 压缩执行裁 17:03）：
// 影子模式（默认）=只出施工报告不采纳；实做模式（--mode build）=落分支（FADE_CHARTER_BUILD_ADOPT=1）。
// 第一期冻结照裁决：运行器骨架/预检裁决门/三道闸/批门件/CEO 定值常量表——碰任一整轮作废（守卫在 runCharterBuild）。
// 用法：node --import tsx src/fade001/charter_build_cli.ts --run-dir <dir> --run-id <id> --mode shadow|build
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { runCharterBuild, type RoundRunnerIo, type RunnerState, type RoundParams } from './round_runner.ts';

const argv = process.argv.slice(2);
const arg = (k: string) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : undefined; };
const runDir = arg('run-dir') ?? '';
const runId = arg('run-id') ?? '';
const mode = (arg('mode') ?? 'shadow').toLowerCase();   // shadow | build
if (!runDir || !runId) {
  console.error('usage: charter_build_cli --run-dir <dir> --run-id <id> --mode shadow|build');
  process.exit(2);
}
if (mode !== 'shadow' && mode !== 'build') {
  console.error(`unsupported mode: ${mode}（shadow=只出报告·build=落分支实做）`);
  process.exit(2);
}
if (mode === 'build') process.env.FADE_CHARTER_BUILD_ADOPT = '1';
// 最小态构造：pending_charter_ref=runDir 最新 charter-*.json（无=skipped 走不猜面）
import { readdirSync } from 'node:fs';
const found = existsSync(runDir) ? readdirSync(runDir).filter((f) => /^charter-.*\.json$/.test(f)).sort() : [];
const st = {
  pending_charter_ref: found.length ? path.join(runDir, found[found.length - 1]) : undefined,
  round_count: Number(arg('round') ?? 0),
  build_fail_streak: 0,
  build_rollback_pending: false,
} as unknown as RunnerState;
const io = {
  root: runDir,
  queueRoot: runDir,
  nowIso: () => new Date().toISOString(),
  chainRunner: { run: async () => { throw new Error('cli 入口不跑链（链外独立步）'); } },
  appendFile: () => {},
  writeFile: () => {},
  readFile: () => { throw new Error('none'); },
} as unknown as RoundRunnerIo;
const params: RoundParams = { run_id: runId, runDir, from_week: arg('from-week') ?? 'W48', to_week: arg('to-week') ?? 'W49', start_date: arg('start-date') ?? '' };
void (async () => {
  const r = await runCharterBuild(io, st, params, runDir);
  console.log(JSON.stringify(r, null, 1));
  process.exit(r.action === 'built' ? 0 : r.action === 'skipped' ? 0 : 3);   // 影子/跳过=0·守卫拒=3
})();
