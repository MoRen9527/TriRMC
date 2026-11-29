import { existsSync } from 'node:fs';
import { runCharterBuild, type RoundRunnerIo, type RunnerState, type RoundParams } from './round_runner.ts';
const argv = process.argv.slice(2);
const arg = (k: string) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : undefined; };
const runDir = arg('run-dir') ?? '';
const runId = arg('run-id') ?? '';
const mode = (arg('mode') ?? 'shadow').toLowerCase();   // shadow | build
const charter = arg('charter');                          // 签过暂存件（显式·CTO 二轮修1）
const week = arg('week') ?? '';                          // 2026-W48 形（挂载步同形）
const tmvRoot = arg('tmv-root') ?? 'D:/Code/ai/TriMetaverse';   // 开发区缺省形
const traceDir = arg('trace-dir') ?? process.env.TEMP + '/dp052b-trace';   // 循环外留痕目录（evolve.sha/build_step 落点·不落暂存位）
const itemsRange = arg('items');                       // 单条影子形：--items 5-5
if (!runDir || !runId) {
  console.error('usage: charter_build_cli --run-dir <dir> --run-id <id> --mode shadow|build --charter <signed> --week 2026-W48 [--items N-M] [--tmv-root <root>] [--round N]');
  process.exit(2);
}
if (mode !== 'shadow' && mode !== 'build') {
  console.error(`unsupported mode: ${mode}（shadow=只出报告·build=落分支实做·暂拒形态）`);
  process.exit(2);
}
if (!charter || !existsSync(charter)) {
  console.error('--charter 必填（签过暂存件显式路径·CTO 二轮修1）——文件不存在');
  process.exit(2);
}
if (mode === 'build') process.env.FADE_CHARTER_BUILD_ADOPT = '1';
// 最小态构造（循环外形）：消费件以 --charter 为准（签过暂存件显式）

const st = {
  pending_charter_ref: charter,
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
const params: RoundParams = { run_id: runId, runDir: traceDir, from_week: week || '2026-W48', to_week: arg('to-week') ?? 'W49', start_date: arg('start-date') ?? '', tmvRoot };
void (async () => {
  const r = await runCharterBuild(io, st, params, runDir, charter, true, itemsRange);   // outsideLoop=true（循环外显式）
  console.log(JSON.stringify(r, null, 1));
  process.exit(r.action === 'built' ? 0 : r.action === 'skipped' ? 0 : 3);   // 影子/跳过=0·守卫拒=3
})();
