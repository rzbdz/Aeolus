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

export function window(
  used: unknown,
  reset: unknown,
  minutes: unknown,
): Window[] {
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
