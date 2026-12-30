// רוכבים בערד — a 3D riding game of the real city of Arad (OpenStreetMap
// data), with character/vehicle selection and a shared daily leaderboard.
// The game engine owns the full-screen canvas + HUD; React only mounts it
// and bridges the leaderboard + live-presence server actions into it.

import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import { initGame } from "./game/engine";

export function App() {
  const ref = useRef<HTMLDivElement>(null);
  const [initError, setInitError] = useState<string | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    try {
      setInitError(null);
      const destroy = initGame(el, {
        loadLeaderboard: () => api.getLeaderboard({}),
        submitScore: (args) => api.submitScore(args),
        syncPresence: (args) => api.syncPresence(args),
        loadPrefs: (args) => api.getPlayerPrefs(args),
        savePrefs: (args) => api.savePlayerPrefs(args),
      });
      return destroy;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setInitError(msg || "שגיאה באתחול הגרפיקה התלת־ממדית (WebGL)");
      return undefined;
    }
  }, []);

  if (initError) {
    return (
      <main
        className="arad-fallback"
        dir="rtl"
        lang="he"
        role="alert"
      >
        <div className="arad-fallback-card">
          <h1>רוכבים בערד</h1>
          <p>לא הצלחנו להפעיל את התצוגה התלת־ממדית בדפדפן הזה.</p>
          <p className="arad-fallback-detail">{initError}</p>
          <button
            type="button"
            className="closeBtn"
            onClick={() => window.location.reload()}
          >
            נסו שוב
          </button>
        </div>
      </main>
    );
  }

  return <div ref={ref} className="arad-game" dir="rtl" lang="he" />;
}
