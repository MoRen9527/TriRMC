// ── OS 侧审计 journal（DEM-028 验收④ 裁形三锚·append-only JSONL）──
// 裁定承录（2026-12-04 ④点名）：
//   ①审计面=最小可行形 append-only journal（JSONL：register/publish/dispatch 三类
//     事件·时间戳+三值+任务 id·**载荷零敏感**——D-46：零配置体/零任务正文/零 token）；
//   ②读面=GET 端点/CLI 直读（机器可读 JSON·非日志文本）；
//   ③对账锚=dispatch 记录 task_id 与 daemon 侧 task 记录可对上（证据链）。
import { appendFileSync, existsSync, readFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type AuditEventName = 'executor_registered' | 'config_published' | 'task_dispatched';

export interface AuditEntry {
  ts: string;
  event: AuditEventName;
  /** 执行端注册面 */
  executor_id?: string;
  capabilities?: string[];
  /** 配置发布面（三值·零配置体·D-46） */
  sink_version?: number;
  snapshot_sha256?: string;
  config_hash?: string;
  /** 任务派发面（id+结果态·零任务正文） */
  task_id?: string;
  employee_id?: string;
  ok?: boolean;
  elapsed_ms?: number;
  error_code?: string;
}

export class AuditJournal {
  constructor(private readonly path: string) {}

  /** append-only 落一条（零 throw·零阻断——审计面不得影响主链）。 */
  record(entry: Omit<AuditEntry, 'ts'> & { ts?: string }): void {
    try {
      mkdirSync(dirname(this.path), { recursive: true });
      const line = JSON.stringify({ ts: entry.ts ?? new Date().toISOString(), ...entry }) + '\n';
      appendFileSync(this.path, line, { flag: 'a', encoding: 'utf-8' });
    } catch { /* 审计面零阻断 */ }
  }

  /** 读面（机器可读 JSON 数组·尾部 N 条·缺卷=[]）。 */
  read(limit = 100): AuditEntry[] {
    try {
      if (!existsSync(this.path)) return [];
      const lines = readFileSync(this.path, 'utf-8').split('\n').filter((l) => l.trim() !== '');
      const tail = limit > 0 ? lines.slice(-limit) : lines;
      return tail.map((l) => JSON.parse(l) as AuditEntry);
    } catch {
      return [];
    }
  }
}
