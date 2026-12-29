// רוכבים בערד — a 3D riding game of the real city of Arad (OpenStreetMap
// data), with character/vehicle selection and a shared daily leaderboard.
// The game engine owns the full-screen canvas + HUD; React only mounts it
// and bridges the leaderboard + live-presence server actions into it.

import { useEffect, useRef } from "react";
import { api } from "./api";
import { initGame } from "./game/engine";

export function App() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!ref.current) return;
    const destroy = initGame(ref.current, {
      loadLeaderboard: () => api.getLeaderboard({}),
      submitScore: (args) => api.submitScore(args),
      syncPresence: (args) => api.syncPresence(args),
      loadPrefs: (args) => api.getPlayerPrefs(args),
      savePrefs: (args) => api.savePlayerPrefs(args),
    });
    return destroy;
  }, []);

  return <div ref={ref} className="arad-game" dir="rtl" lang="he" />;
}
