// ── daemon 侧配置下沉消费面（DEM-028 Q3 裁形：拉为主·boot+周期·对表拒载）──
// 裁定承录（cto-dem028-technical-rulings-20261204 ac7a51890）：
//   · OS 暴露 GET /v1/config/snapshot（三值 manifest+配置体·payload 单一真源）；
//   · daemon 侧拉：boot 拉一次+周期拉（与 key-cache 15min pull 同族形）；
//   · **对表拒载**：版本+双哈希全匹配=apply 原子落盘（tmp+rename）；任一不齐=
//     拒用+告警+**保留现值**（fail-closed·零清空零重启）。
// D-46：告警面只载归因码/三值计数面——零配置值回显。
// 降级梯（照 key-cache 纪律）：拉失败不阻塞本域运行——保留现值+告警（「拉取失败
// 不阻塞本域面运行」口径同族）。
import { mkdirSync, readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  verifySnapshot, selfConsistent,
  type ConfigSnapshot, type SinkManifest,
} from '../os/config-snapshot.js';

export const PULL_INTERVAL_MS = 15 * 60 * 1000;   // 15min·key-cache 同族形

export interface SinkConsumerOptions {
  /** OS 面 base（缺省 http://127.0.0.1:8714——OS 端口核准位）。 */
  osBaseUrl?: string;
  /** 下沉配置落盘点（daemon 本地 state 目录）。 */
  storePath: string;
  /** 周期拉间隔（缺省 15min·测试可短）。 */
  intervalMs?: number;
  /** 告警回调（daemon notify 链接线面·D-46 只收归因码面）。 */
  onAlert?: (alert: { code: string; reason?: string; held?: SinkManifest; fetched?: SinkManifest }) => void;
  /** apply 成功回调（新配置生效面接线用）。 */
  onApplied?: (snapshot: ConfigSnapshot) => void;
  /** fetch 实现注入（测试面）。 */
  fetchImpl?: typeof fetch;
  /** 时钟注入（测试面）。 */
  nowIso?: () => string;
}

export interface SinkApplyState {
  held: SinkManifest | null;
  last_pull_at: string | null;
  last_result: 'applied' | 'noop' | 'rejected' | 'unreachable' | 'never';
  last_reason?: string;
}

export class SinkConsumer {
  private osBase: string;
  private storePath: string;
  private intervalMs: number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private state: SinkApplyState = { held: null, last_pull_at: null, last_result: 'never' };

  constructor(private readonly opts: SinkConsumerOptions) {
    this.osBase = (opts.osBaseUrl ?? 'http://127.0.0.1:8714').replace(/\/$/, '');
    this.storePath = opts.storePath;
    this.intervalMs = opts.intervalMs ?? PULL_INTERVAL_MS;
  }

  /** 读现值（daemon 本地落盘点持有的配置+三值·缺=null）。 */
  readHeld(): { snapshot: ConfigSnapshot } | null {
    try {
      if (!existsSync(this.storePath)) return null;
      const doc = JSON.parse(readFileSync(this.storePath, 'utf-8')) as ConfigSnapshot;
      return selfConsistent(doc) ? { snapshot: doc } : null;   // 本地卷篡改=视同无现值
    } catch { return null; }
  }

  /** 单次拉取+对表+（过）apply。@returns 结果面。 */
  async pullOnce(): Promise<SinkApplyState> {
    const nowIso = this.opts.nowIso ?? (() => new Date().toISOString());
    const fetchImpl = this.opts.fetchImpl ?? globalThis.fetch;
    this.state.last_pull_at = nowIso();

    let fetched: ConfigSnapshot;
    try {
      const res = await fetchImpl(`${this.osBase}/v1/config/snapshot`);
      if (!res.ok) throw new Error(`status=${res.status}`);
      fetched = (await res.json()) as ConfigSnapshot;
    } catch {
      this.state.last_result = 'unreachable';
      this.state.last_reason = 'os_unreachable';
      this.alert({ code: 'sink_pull_unreachable', held: this.state.held ?? undefined });
      return { ...this.state };   // 返回快照（防内部引用暴露）   // 拉失败不阻塞本域（保留现值）
    }

    // 快照自洽面（途中篡改/半包面拒载）
    if (!selfConsistent(fetched)) {
      this.state.last_result = 'rejected';
      this.state.last_reason = 'snapshot_inconsistent';
      this.alert({ code: 'sink_rejected', reason: 'snapshot_inconsistent', fetched: manifestOf(fetched) });
      return { ...this.state };   // 返回快照（防内部引用暴露）
    }

    // 版本分级判定（R2 补裁 d9166030a 定稿表·verifySnapshot 保留为同版本等值工具）：
    //   fetched > held → selfConsistent 自洽即 apply（**跳版亦 apply**——拉取总取最新体）
    //   == 同体 → no-op 幂等（不写盘不告警）
    //   == 异体 → 拒 + 告警（reason=verifySnapshot 细分）
    //   fetched < held → 拒 + 告警（version_rollback·防回滚/错序）
    //   不可达 → 保留现值不阻塞（上方已处理）
    const held = this.state.held ?? this.readHeld()?.snapshot ?? null;
    if (held) {
      const heldManifest: SinkManifest = held;
      const fetchedManifest = manifestOf(fetched);
      if (fetched.sink_version < held.sink_version) {
        this.state.last_result = 'rejected';
        this.state.last_reason = 'version_rollback';
        this.alert({ code: 'sink_rejected', reason: 'version_rollback', held: heldManifest, fetched: fetchedManifest });
        return { ...this.state };   // 返回快照（防内部引用暴露）
      }
      if (fetched.sink_version === held.sink_version) {
        const check = verifySnapshot(heldManifest, fetchedManifest);   // 同版本等值工具
        if (check.ok) {
          this.state.last_result = 'noop';   // 同体=幂等零动作
          return { ...this.state };   // 返回快照（防内部引用暴露）
        }
        this.state.last_result = 'rejected';
        this.state.last_reason = check.reason;
        this.alert({ code: 'sink_rejected', reason: check.reason, held: heldManifest, fetched: fetchedManifest });
        return { ...this.state };   // 返回快照（防内部引用暴露）
      }
      // fetched > held：升级/跳版——selfConsistent 已在前置验过→直落 apply 面
    }

    // apply 原子落盘（tmp+rename）
    mkdirSync(dirname(this.storePath), { recursive: true });
    const tmp = `${this.storePath}.tmp-${process.pid}`;
    writeFileSync(tmp, JSON.stringify(fetched, null, 1) + '\n', 'utf-8');
    renameSync(tmp, this.storePath);
    this.state.held = manifestOf(fetched);
    this.state.last_result = 'applied';
    this.state.last_reason = undefined;
    try { this.opts.onApplied?.(fetched); } catch { /* 接线面零阻断 */ }
    return { ...this.state };   // 返回快照（防内部引用暴露）
  }

  /** boot 拉一次+周期（15min 同族）。 */
  start(): void {
    void this.pullOnce();
    if (this.timer) return;
    this.timer = setInterval(() => { void this.pullOnce(); }, this.intervalMs);
    if (typeof this.timer.unref === 'function') this.timer.unref();
  }

  stop(): void {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
  }

  status(): SinkApplyState {
    return { ...this.state };
  }

  private alert(a: { code: string; reason?: string; held?: SinkManifest; fetched?: SinkManifest }): void {
    try { this.opts.onAlert?.(a); } catch { /* 告警面零阻断 */ }
  }
}

function manifestOf(s: ConfigSnapshot): SinkManifest {
  return { sink_version: s.sink_version, snapshot_sha256: s.snapshot_sha256, config_hash: s.config_hash };
}
