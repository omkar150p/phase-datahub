export type Severity = "INFO" | "WARNING" | "CRITICAL" | "RECOVERY";
export interface Condition {
  event: string;
  severity: Exclude<Severity, "RECOVERY">;
  component: string;
  message: string;
  action: string;
  metrics: Record<string, string | number | boolean | null>;
}
interface Incident extends Condition {
  incidentId: string;
  firstAt: string;
  lastAt: string;
  notifiedAt: number;
}
export interface AlertEvent extends Condition {
  incidentId: string;
  firstAt: string;
  lastAt: string;
}
export type AlertNotification = Omit<AlertEvent, "severity"> & { severity: Severity };

export function updateIncidents(
  previous: readonly Incident[], current: readonly Condition[], now: number, cooldownMs: number, repeatMs: number, unobserved = new Set<string>(),
) {
  const at = new Date(now).toISOString();
  const old = new Map(previous.map(item => [item.event, item]));
  const active: Incident[] = [];
  const notifications: AlertNotification[] = [];
  for (const condition of current) {
    const existing = old.get(condition.event);
    old.delete(condition.event);
    const item: Incident = { ...condition, incidentId: existing?.incidentId ?? condition.event + "/" + at,
      firstAt: existing?.firstAt ?? at, lastAt: at, notifiedAt: existing?.notifiedAt ?? 0 };
    const elapsed = now - item.notifiedAt;
    if (!existing || elapsed >= repeatMs || (existing.severity !== condition.severity && elapsed >= cooldownMs)) {
      item.notifiedAt = now;
      notifications.push(item);
    }
    active.push(item);
  }
  for (const incident of old.values()) {
    if (unobserved.has(incident.event)) {
      active.push(incident);
      continue;
    }
    notifications.push({ ...incident, lastAt: at, severity: "RECOVERY", message: "Condition cleared: " + incident.event });
  }
  return { active, notifications };
}

export type ActiveIncidents = ReturnType<typeof updateIncidents>["active"];
