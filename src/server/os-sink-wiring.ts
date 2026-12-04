// ── daemon 侧 OS 下沉挂接线（DEM-028 窗序①·CTO 裁定护栏形）──
// 护栏承录（ac7a51890 次轮裁定）：
//   · app.ts/server 改动=源码面改（dist 部署另走窗·运行中 8710 进程零触）；
//   · **挂接失败不阻塞 boot**（fail-open 至现值·告警替代炸段——SinkConsumer 内部
//     全 try/catch 面+本件构造零 throw 面）；
//   · 影子纪律：**缺省不启用**（TRIRMC_OS_SINK_ENABLED='1' 显式开——未开=零行为
//     变化·部署窗才开）；
//   · D-46：告警 console 面只载归因码（零配置值）。
// 本件=纯函数构造面（白盒可测·app.ts 只调两个生命周期方法）。
import * as path from 'node:path';
import type { TriMCEnv } from '../config/env.js';
import { SinkConsumer } from '../config/sink-consumer.js';

export interface OsSinkWiringDeps {
  /** 日志缝（测试注入）。 */
  log?: (line: string) => void;
  warn?: (line: string) => void;
  /** 配置根覆盖（测试注入·缺省 TRIRMC_CONFIG_DIR 或 ./data）。 */
  configDir?: string;
}

/**
 * 依 env 构造 daemon 侧下沉消费者。未启用=null（零行为变化）。
 * 构造面零 throw（护栏：失败不阻塞 boot）。
 */
export function createOsSinkWiring(env: TriMCEnv, deps: OsSinkWiringDeps = {}): SinkConsumer | null {
  try {
    if (!env.osSinkEnabled) return null;
    const log = deps.log ?? ((l: string) => console.log(l));
    const warn = deps.warn ?? ((l: string) => console.warn(l));
    const configDir = deps.configDir ?? process.env.TRIRMC_CONFIG_DIR ?? path.resolve('data');
    return new SinkConsumer({
      osBaseUrl: env.osBaseUrl,   // undefined→SinkConsumer 缺省 8714
      storePath: path.join(configDir, 'os-sink', 'sink-config.json'),
      onAlert: (a) => warn(`[trirmc:os-sink] ${a.code}${a.reason ? ` reason=${a.reason}` : ''}`),
      onApplied: (s) => log(`[trirmc:os-sink] applied sink_version=${s.sink_version}`),
    });
  } catch (e) {
    // 护栏：挂接失败不阻塞 boot——告警替代炸段（D-46 码面）
    (deps.warn ?? console.warn)(`[trirmc:os-sink] wiring_init_failed: ${e instanceof Error ? e.message.slice(0, 120) : 'unknown'}`);
    return null;
  }
}
