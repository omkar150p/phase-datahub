import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lstat, open, rename } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { DEFAULT_ENDPOINT, intEnv, requireEnv, spoolConfig } from "./config.js";
import { createPool } from "./database.js";
import { logJson } from "./log.js";
import { emptyMonitorMemory, readLocalJson, ReliabilityMonitor, type MonitorMemory } from "./reliability-monitor.js";
import type { Severity } from "./monitor-alerts.js";

const execute = promisify(execFile);

function parseLevels(): Record<string, Exclude<Severity, "RECOVERY">> {
  const raw: unknown = JSON.parse(process.env.MONITOR_ALERT_LEVELS ?? "{}");
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Invalid alert level policy");
  for (const [event, level] of Object.entries(raw)) {
    if (!/^[a-z][a-z0-9_]+$/.test(event) || !["INFO", "WARNING", "CRITICAL"].includes(String(level))) {
      throw new Error("Invalid alert level override");
    }
  }
  return raw as Record<string, Exclude<Severity, "RECOVERY">>;
}

async function save(path: string, status: { memory: MonitorMemory; status: object }) {
  const dir = dirname(path);
  const info = await lstat(dir);
  if (!info.isDirectory() || info.isSymbolicLink() || (info.mode & 0o077) !== 0 ||
      (process.getuid && info.uid !== process.getuid())) throw new Error("Unsafe monitor state directory");
  const temporary = join(dir, ".monitor-" + randomUUID());
  const file = await open(temporary, "wx", 0o600);
  try {
    await file.writeFile(JSON.stringify(status) + "\n");
    await file.sync();
  } finally {
    await file.close();
  }
  await rename(temporary, path);
  const parent = await open(dir, "r");
  try {
    await parent.sync();
  } finally {
    await parent.close();
  }
}

async function notify(...args: string[]) {
  if (!process.env.NOTIFY_SOCKET) return;
  await execute("/usr/bin/systemd-notify", args, { timeout: 2_000 });
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args[0] && !["--once", "--status"].includes(args[0]))) throw new Error("Invalid monitor arguments");
  const path = requireEnv("MONITOR_STATE_FILE");
  if (!isAbsolute(path) || resolve(path) !== path) throw new Error("Monitor state path must be absolute and canonical");
  if (args[0] === "--status") {
    const current = await readLocalJson<{ status: { at: string; healthy: boolean } }>(path);
    console.log(JSON.stringify(current.status));
    const at = Date.parse(current.status.at);
    if (!current.status.healthy || !Number.isFinite(at) ||
        Date.now() - at > intEnv("MONITOR_STATUS_MAX_AGE_MS", 240_000, 1_000, 86_400_000)) process.exitCode = 1;
    return;
  }
  if (process.platform !== "linux") throw new Error("Monitor state persistence requires Linux filesystem semantics");

  const spool = spoolConfig();
  if (dirname(path) === spool.path || path.startsWith(spool.path + "/")) throw new Error("Monitor state must be outside the spool");
  const stop = new AbortController();
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => stop.abort());
  const pollMs = intEnv("MONITOR_INTERVAL_MS", 120_000, 500, 3_600_000);
  const pool = createPool(requireEnv("MONITOR_DATABASE_URL"), "-c default_transaction_read_only=on");
  pool.on("error", () => logJson("warn", "monitor_postgres_connection_error"));
  try {
    const monitor = new ReliabilityMonitor(process.env.PHASE_RPC_URL ?? DEFAULT_ENDPOINT, spool.path, spool.limits, pool, {
      heartbeatMs: intEnv("MONITOR_COLLECTOR_HEARTBEAT_MS", 45_000, 500, 3_600_000),
      identityIntervalMs: intEnv("MONITOR_IDENTITY_INTERVAL_MS", 900_000, 500, 86_400_000),
      viewStaleMs: intEnv("MONITOR_VIEW_STALE_MS", 600_000, 500, 86_400_000),
      latestStaleMs: intEnv("MONITOR_LATEST_STALE_MS", 600_000, 500, 86_400_000),
      finalizedStaleMs: intEnv("MONITOR_FINALIZED_STALE_MS", 1_800_000, 500, 86_400_000),
      pendingStaleMs: intEnv("MONITOR_PENDING_STALE_MS", 300_000, 500, 86_400_000),
      rpcSlowMs: intEnv("MONITOR_RPC_SLOW_MS", 15_000, 100, 180_000),
      cooldownMs: intEnv("MONITOR_ALERT_COOLDOWN_MS", 120_000, 0, 86_400_000),
      repeatMs: intEnv("MONITOR_ALERT_REPEAT_MS", 900_000, 500, 86_400_000),
      probeLimit: intEnv("MONITOR_VIEW_PROBE_LIMIT", 32, 1, 250),
      alertLevels: parseLevels(),
      archive: process.env.ARCHIVE_MONITOR_STATUS_FILE ? {
        path: process.env.ARCHIVE_MONITOR_STATUS_FILE,
        maxStatusAgeMs: intEnv("ARCHIVE_MONITOR_STATUS_MAX_AGE_MS", 240_000, 1000, 86_400_000),
        pendingAgeMs: intEnv("ARCHIVE_MONITOR_PENDING_AGE_MS", 600_000, 1000, 86_400_000),
        maxRemoteBytes: process.env.ARCHIVE_MONITOR_WARNING_MIB ?
          intEnv("ARCHIVE_MONITOR_WARNING_MIB", 0, 1, 1_048_576) * 1024 * 1024 : null,
      } : undefined,
    }, intEnv("MONITOR_RPC_TIMEOUT_MS", 4_000, 100, 30_000), intEnv("MONITOR_RPC_RETRIES", 1, 0, 2));

    let state = emptyMonitorMemory();
    try {
      const stored = await readLocalJson<{ memory?: MonitorMemory }>(path);
      if (!stored.memory || !Array.isArray(stored.memory.incidents) || !stored.memory.rpc || !stored.memory.view) {
        throw new Error("Invalid monitor state");
      }
      state = stored.memory;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    let ready = false;
    while (!stop.signal.aborted) {
      const report = await monitor.sample(state);
      try {
        await save(path, report);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException)?.code;
        if (code !== "ENOSPC" && code !== "EDQUOT") throw error;
        logJson("error", "monitor_state_storage_unavailable", { code });
      }
      state = report.memory;
      if (!ready) {
        await notify("--ready");
        ready = true;
      }
      await notify("WATCHDOG=1");
      for (const alert of report.notifications) {
        logJson(alert.severity === "CRITICAL" ? "error" : alert.severity === "WARNING" ? "warn" : "info",
          "reliability_alert", { alert });
      }
      logJson("info", "monitor_sample", { status: report.status });
      if (args[0] === "--once") break;
      // A stalled sample stops watchdog messages. A normal between-sample wait does not.
      const wake = Date.now() + pollMs;
      while (!stop.signal.aborted && Date.now() < wake) {
        try {
          await delay(Math.min(10_000, wake - Date.now()), undefined, { signal: stop.signal });
        } catch (error) {
          if (!stop.signal.aborted) throw error;
        }
        if (!stop.signal.aborted) await notify("WATCHDOG=1");
      }
    }
  } finally {
    await pool.end();
  }
}

main().catch(error => {
  logJson("error", "monitor_failed", { code: (error as NodeJS.ErrnoException)?.code ?? "monitor_configuration_or_io" });
  process.exitCode = 1;
});
