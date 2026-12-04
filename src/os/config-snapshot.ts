// ── 配置下沉快照面（DEM-028 Q3 裁形：daemon 拉为主+push 只通知）──
// 裁定承录（ac7a51890）：
//   · OS 暴露 GET /v1/config/snapshot——manifest 承载 sink_version/snapshot_sha256/
//     config_hash 三值+配置体；payload 永远走 pull（单一真源）·POST /notify 只做
//     「立即拉」通知（不带配置体）。
//   · **对表拒载**（daemon 侧消费形·本模块提供 OS 侧产出与校验共面）：
//     版本+双哈希全匹配=apply 原子落盘；任一不齐=拒用+告警+保留现值
//     （fail-closed·零清空零重启·D-46 值面零回显）。
// 三值语义：
//   sink_version   = 下沉版本号（单调递增·每次 OS 改配置 +1）
//   snapshot_sha256= 配置体规范化 JSON 的 sha256（快照内容指纹）
//   config_hash    = 配置语义摘要（键排序+值归一后 sha256——防仅空白/键序差异误判）
// 校验形=三方对表（daemon 持有的三值 vs 拉到的 manifest 三值·全等才 apply）。
import { createHash } from 'node:crypto';

export interface SinkManifest {
  sink_version: number;
  snapshot_sha256: string;
  config_hash: string;
}

export interface ConfigSnapshot extends SinkManifest {
  /** 配置体（payload 单一真源·daemon 拉取面承载）。 */
  config: Record<string, unknown>;
  /** OS 侧生成时刻（ISO·审计面）。 */
  generated_at: string;
}

/** 规范化 JSON（键排序递归·稳定串形——快照/摘要两指纹共用基）。 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
}

export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** 由配置体+版本生成完整快照（三值齐算·单函数产形）。 */
export function buildSnapshot(config: Record<string, unknown>, sinkVersion: number, nowIso = new Date().toISOString()): ConfigSnapshot {
  if (!Number.isInteger(sinkVersion) || sinkVersion < 1) {
    throw new Error('sink_version 须为 ≥1 整数（单调递增面）');
  }
  const canonical = canonicalJson(config);
  return {
    sink_version: sinkVersion,
    snapshot_sha256: sha256Hex(canonical),
    config_hash: sha256Hex(canonicalJson({ config })),  // 语义摘要：包裹后规范化（键序/空白无关）
    config: JSON.parse(JSON.stringify(config)) as Record<string, unknown>,  // 快照值面深拷贝（防外部引用变异）
    generated_at: nowIso,
  };
}

/** 三值对表（daemon 消费面·fail-closed 拒载判据）。 */
export function verifySnapshot(
  held: SinkManifest,
  snapshot: SinkManifest,
): { ok: boolean; reason?: 'version_mismatch' | 'snapshot_sha_mismatch' | 'config_hash_mismatch' } {
  if (held.sink_version !== snapshot.sink_version) return { ok: false, reason: 'version_mismatch' };
  if (held.snapshot_sha256 !== snapshot.snapshot_sha256) return { ok: false, reason: 'snapshot_sha_mismatch' };
  if (held.config_hash !== snapshot.config_hash) return { ok: false, reason: 'config_hash_mismatch' };
  return { ok: true };
}

/** 快照完整性自检（拿到 manifest+config 后先验自身三值是否自洽——防途中篡改）。 */
export function selfConsistent(snapshot: ConfigSnapshot): boolean {
  const recomputed = buildSnapshot(snapshot.config, snapshot.sink_version, snapshot.generated_at);
  return recomputed.snapshot_sha256 === snapshot.snapshot_sha256
    && recomputed.config_hash === snapshot.config_hash;
}
