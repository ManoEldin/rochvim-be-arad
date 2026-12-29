// Standalone client: POSTs {action, args} to the local server (server/index.mjs).
async function call(action: string, args: object) {
  const r = await fetch("/actions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, args }),
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data?.error || "שגיאת שרת");
  return data;
}
export const api = {
  getLeaderboard: (args: object) => call("getLeaderboard", args),
  submitScore: (args: object) => call("submitScore", args),
  getPlayerPrefs: (args: object) => call("getPlayerPrefs", args),
  savePlayerPrefs: (args: object) => call("savePlayerPrefs", args),
  syncPresence: (args: object) => call("syncPresence", args),
};
export type ApiRequest<T, K extends keyof T> = Parameters<Extract<T[K], (...a: never[]) => unknown>>[0];
export type ApiResponse<T, K extends keyof T> = Awaited<ReturnType<Extract<T[K], (...a: never[]) => unknown>>>;
