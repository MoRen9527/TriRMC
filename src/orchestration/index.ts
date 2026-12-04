// ── daemon 侧编排聚合口（DEM-028 第一段收窄·2026-12-04 CTO 裁批）──
// 收窄面：本 index 现仅导出 daemon 执行端职责面=session-bridge（T2 dsh 形）。
// 其余七件（types/capability-router/cost-controller/dispatch-proxy/employee-registry/
// employee-scheduler/trilc-executor）职能已由 OS 侧 src/os/ 接管——daemon src 对其
// 零消费（CTO 实锚双证：app.ts 直引 session-bridge 件本身·index 零 import；且
// session-bridge 零相对 import）——本 index 不再 re-export 兜底面，防未来误引
// deprecated 件。原全量 re-export 形=第一段前史（git 可溯）。
// 物理删七件=候 DEM-028 验收销账后独立窗（CTO 裁·第二段）。
export { spawnSession, listAgents, sendMessage, buildRegistry } from './session-bridge.js';
export type { AgentSession, SessionBridgeOptions, SpawnResult, SendMessageResult } from './session-bridge.js';
