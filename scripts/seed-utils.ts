import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export function idFor(value: string): string {
  const h = createHash("sha256").update(value).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

export function syntheticUsers(db: DatabaseSync, excludeId?: string) {
  const users = db
    .prepare(
      "SELECT id, email FROM user WHERE email GLOB 'climber[0-9]*@example.com' ORDER BY CAST(substr(email, 8) AS INTEGER)",
    )
    .all() as { id: string; email: string }[];
  return users.filter(
    ({ id, email }) =>
      id !== excludeId && /^climber[1-9]\d*@example\.com$/.test(email) && id !== idFor(email),
  );
}

export function friendshipPair(a: string, b: string) {
  return a < b ? [a, b] : [b, a];
}

export function shiftDate(value: string, days: number): string {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}
