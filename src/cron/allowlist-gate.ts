/** CA-02 M 面命令白名单门（N4a 施工·TriRMC 侧·对齐 CA-01 R 面正形同形镜像）。
 *  env 名=TRIRMC_CRON_COMMAND_ALLOWLIST（CU-02 对表会候定名注：CA-02 原文
 *  「TriRMC 侧 env 名候对表会定」——本形按 TRIRMC_ 前缀同构落·对表会若改名=env 载体
 *  单点改·门形零动）。其余语义同 TriMMC/src/cron/allowlist-gate.ts（CA-01 镜像）。 */
export function cronCommandHttpAllowed(command: unknown): boolean {
  if (typeof command !== 'string' || !command.trim()) return true;
  const entries = (process.env.TRIRMC_CRON_COMMAND_ALLOWLIST ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return entries.includes(command.trim());
}
