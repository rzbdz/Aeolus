type Window = {
  observedAt?: number;
  usedPercent?: number;
  resetsAt?: number;
  minutes?: number;
};
export type Quota = {
  state: "available" | "exhausted" | "unknown";
  checkedAt: number;
  windows: Window[];
};
export const unknown = (): Quota => ({
  state: "unknown",
  checkedAt: Date.now(),
  windows: [],
});

function window(used: unknown, reset: unknown, minutes: unknown): Window[] {
  const usedPercent =
    typeof used === "number" && used >= 0 && used <= 100 ? used : undefined;
  const resetsAt =
    typeof reset === "number" && Number.isSafeInteger(reset) && reset > 0
      ? reset
      : undefined;
  if (usedPercent === undefined && resetsAt === undefined) return [];
  return [
    {
      usedPercent,
      resetsAt,
      minutes: typeof minutes === "number" && minutes > 0 ? minutes : undefined,
    },
  ];
}

export function codexQuota(data: any): Quota {
  const bucket = data?.rateLimitsByLimitId?.codex ?? data?.rateLimits;
  const windows = [bucket?.primary, bucket?.secondary].flatMap((w) =>
    window(w?.usedPercent, w?.resetsAt, w?.windowDurationMins),
  );
  const allowed = data?.ordinaryUsageAllowed;
  // A reset timestamp or rounded percentage cannot prove that access has returned.
  const blocked =
    allowed === false ||
    bucket?.spendControlReached === true ||
    [
      "rate_limit_reached",
      "workspace_owner_credits_depleted",
      "workspace_member_credits_depleted",
      "workspace_owner_usage_limit_reached",
      "workspace_member_usage_limit_reached",
    ].includes(bucket?.rateLimitReachedType);
  return {
    state: blocked ? "exhausted" : allowed === true ? "available" : "unknown",
    checkedAt: Date.now(),
    windows,
  };
}

export function claudeQuota(info: any): Quota {
  const q = unknown();
  const mins =
    info?.rateLimitType === "five_hour"
      ? 300
      : info?.rateLimitType === "seven_day"
        ? 10080
        : undefined;
  if (
    info?.status === "rejected" &&
    (info.errorCode === "credits_required" || mins)
  )
    q.state = "exhausted";
  if (info?.status === "allowed" || info?.status === "allowed_warning")
    q.state = "available";
  for (const [key, minutes] of periods) {
    const item =
      info?.unifiedWindows?.[key] ?? (minutes === mins ? info : undefined);
    if (item?.status === "rejected") q.state = "exhausted";
    q.windows.push(
      ...window(fraction(item?.utilization), reset(item?.resetsAt), minutes),
    );
  }
  if (!mins && !q.windows.length)
    q.windows = window(
      fraction(info?.utilization),
      reset(info?.resetsAt),
      undefined,
    );
  return q;
}

const periods = [
  ["five_hour", 300],
  ["seven_day", 10080],
] as const;
function reset(value: unknown) {
  return typeof value === "string"
    ? Math.floor(Date.parse(value) / 1000)
    : value;
}
function fraction(value: unknown) {
  return typeof value === "number"
    ? Math.round(value * 10000) / 100
    : undefined;
}

// Control responses use percentages. Streamed events use fractions.
export function claudeUsage(data: any): Quota {
  const q = unknown();
  if (data?.rate_limits_available !== true) return q;
  for (const [key, minutes] of periods) {
    const item = data.rate_limits?.[key];
    q.windows.push(
      ...window(item?.utilization, reset(item?.resets_at), minutes),
    );
  }
  if (q.windows.some((w) => w.usedPercent === 100)) q.state = "exhausted";
  else if (
    q.windows.length === 2 &&
    q.windows.every((w) => w.usedPercent !== undefined)
  )
    q.state = "available";
  return q;
}
