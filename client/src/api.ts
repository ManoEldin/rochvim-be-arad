// Standalone client: POSTs {action, args} to the local server (server/index.mjs).
import type {
  CharacterId,
  LeaderboardData,
  PlayerPrefs,
  PresenceData,
  SubmitScoreArgs,
  SubmitScoreResult,
  SyncPresenceArgs,
  VehicleId,
} from "./game/engine";

interface CallOptions {
  keepalive?: boolean;
  timeoutMs?: number;
}

async function call<TResponse>(
  action: string,
  args: object,
  options: CallOptions = {},
): Promise<TResponse> {
  const init: RequestInit = {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, args }),
  };

  if (options.keepalive) {
    init.keepalive = true;
  } else {
    init.signal = AbortSignal.timeout(options.timeoutMs ?? 10_000);
  }

  let response: Response;
  try {
    response = await fetch("/actions", init);
  } catch (err) {
    throw new Error("לא ניתן להתחבר לשרת המשחק", { cause: err });
  }

  let data: unknown = null;
  try {
    data = await response.json();
  } catch (err) {
    if (!response.ok) {
      throw new Error(`שגיאת שרת (${response.status})`, { cause: err });
    }
    throw new Error("תגובת שרת לא תקינה", { cause: err });
  }

  if (!response.ok) {
    const message =
      data && typeof data === "object" && "error" in data && typeof data.error === "string"
        ? data.error
        : `שגיאת שרת (${response.status})`;
    throw new Error(message);
  }

  return data as TResponse;
}

export const api = {
  getLeaderboard: (args: Record<string, never> = {}) =>
    call<LeaderboardData>("getLeaderboard", args),
  submitScore: (args: SubmitScoreArgs) =>
    call<SubmitScoreResult>("submitScore", args),
  getPlayerPrefs: (args: { nickname: string }) =>
    call<PlayerPrefs>("getPlayerPrefs", args),
  savePlayerPrefs: (args: {
    nickname: string;
    character: CharacterId;
    vehicle: VehicleId;
  }) => call<{ ok: boolean }>("savePlayerPrefs", args),
  syncPresence: (args: SyncPresenceArgs) =>
    call<PresenceData>("syncPresence", args, {
      keepalive: args.mode === "leave",
      timeoutMs: 6_000,
    }),
};

export type ApiRequest<T, K extends keyof T> = Parameters<
  Extract<T[K], (...a: never[]) => unknown>
>[0];
export type ApiResponse<T, K extends keyof T> = Awaited<
  ReturnType<Extract<T[K], (...a: never[]) => unknown>>
>;
