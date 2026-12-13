export const frame = (value: unknown) => JSON.stringify(value) + "\n";
export const request = (id: string, method: string, params: unknown) =>
  frame({ id, method, params });
export const initialize = () =>
  request("init", "initialize", {
    clientInfo: { name: "aeolus", version: "1" },
  });
export const initialized = () => frame({ method: "initialized" });
