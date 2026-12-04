// ── OS 包导出面（DEM-028 Q1 裁形：新写最小导出面·禁搬原 index）──
// 裁定承录（ac7a51890）：原 src/orchestration/index.ts re-export 含 session-bridge
// （留 daemon 面）——OS 包禁搬原 index（防拖链），本件=OS 侧最小导出面：
// 七件面=types（类型契约）+capability-router（route）+employee-registry
// （loadEmployeeRegistry）+employee-scheduler（transition/assign/escalate/isTimedOut/getConfig）
// +cost-controller（七件）+dispatch-proxy（dispatch/dispatchAsync+四类型）
// +trilc-executor（OS 形::DaemonDispatchExecutor）+config-snapshot（下沉三件套）+server（OS 服务）。
// **session-bridge 零导出**（留 daemon——Q1 裁）。
export * from './types.js';
export { loadEmployeeRegistry } from './employee-registry.js';
export type { LoadResult } from './employee-registry.js';
export { route } from './capability-router.js';
export { transition, assign, escalate, isTimedOut, getConfig } from './employee-scheduler.js';
export { estimateCost, checkBudget, recordCost, getBudgetState, getModelTierPolicy, resetBudget } from './cost-controller.js';
export { dispatch, dispatchAsync } from './dispatch-proxy.js';
export type { DispatchDeps, AsyncDispatchDeps, DispatchExecutor, DispatchExecutorContext } from './dispatch-proxy.js';
export { DaemonDispatchExecutor } from './trilc-executor.js';
export {
  buildSnapshot, verifySnapshot, selfConsistent, canonicalJson, sha256Hex,
  type SinkManifest, type ConfigSnapshot,
} from './config-snapshot.js';
export { createOsServer, OS_DEFAULT_PORT, type OsServerOptions } from './server.js';
