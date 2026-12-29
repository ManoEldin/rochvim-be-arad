# רוכבים בערד 🚲

משחק רכיבה תלת־ממדי בעיר ערד האמיתית, בנוי מנתוני OpenStreetMap:
בחירת דמות וכלי רכיבה, רכיבה חופשית, 8 משימות שליחויות מתוזמנות,
טבלת מובילים יומית משותפת ונוכחות חיה (רואים שחקנים אחרים רוכבים בעיר בזמן אמת).

הפרויקט נבנה במקור כ־Space בתוך Muse, והחבילה הזו היא ייצוא מלא של הקוד
לצורך העלאה ל־Git ופיתוח עצמאי. אין בחבילה סודות ואין נתוני משתמשים
(מסד הנתונים החי לא נכלל — רק הסכמה והמיגרציות).

## מבנה התיקיות

```
rochvim-be-arad/
├── README.md                  ← הקובץ הזה
├── package.json               ← תלויות ציבוריות מ-npm (ראו הערה על ה-SDK למטה)
├── tsconfig.base.json         ← הגדרות TypeScript משותפות
├── client/                    ← קוד הלקוח (React + Three.js)
│   ├── index.html             ← דף הכניסה
│   ├── build.mjs              ← סקריפט הבנייה (תלוי ב-SDK של Muse, ראו למטה)
│   ├── tsconfig.json
│   └── src/
│       ├── main.tsx           ← נקודת הכניסה של React
│       ├── App.tsx            ← מחבר את מנוע המשחק לפעולות השרת
│       ├── api.ts             ← לקוח RPC מטויפס לפעולות השרת
│       ├── theme.css          ← כל עיצוב ה-UI (מסך פתיחה, HUD, בחירת דמות…)
│       ├── globals.d.ts
│       └── game/
│           ├── engine.ts      ← מנוע המשחק כולו: עיר תלת־ממדית, דמויות,
│           │                      כלי רכיבה, פיזיקה, תנועה, הולכי רגל,
│           │                      משימות, מינימפה ומפה גדולה
│           └── arad-data.ts   ← נתוני המפה של ערד (OpenStreetMap, אפויים
│                                  מראש: בניינים, כבישים, עצים, מקומות…)
├── server/                    ← קוד השרת
│   ├── tsconfig.json
│   └── src/
│       ├── actions.ts         ← חמש פעולות השרת: טבלת מובילים, שליחת
│       │                          ניקוד, העדפות שחקן, נוכחות חיה
│       └── schema.ts          ← סכמת מסד הנתונים (Drizzle ORM, SQLite)
├── drizzle/                   ← מיגרציות SQL של מסד הנתונים, לפי הסדר
│   ├── 0001_initial.sql … 0009_drop_unused_score_check_tables.sql
│   └── meta/_journal.json
├── assets/
│   └── icon.webp              ← אייקון המשחק
└── docs/
    ├── muse-space.json        ← מטא־דאטה של ה-Space המקורי ב-Muse (לעיון)
    └── AGENTS-muse.md         ← הנחיות עריכה מקוריות מתוך Muse (לעיון)
```

## איך מריצים מקומית

### בתוך Muse (כמו היום)
הקוד כמו שהוא רץ בתוך Muse: פלטפורמת Muse מספקת את
`@hatch/space-sdk`, את שרת הפעולות ואת מסד הנתונים. אין צורך בהתקנה.

### מחוץ ל-Muse — המשחק עצמו (בלי שרת)
המשחק עצמו לא תלוי בשרת: כל נתוני המפה אפויים בתוך
`client/src/game/arad-data.ts`, והמנוע (`engine.ts`) מקבל את פעולות
השרת כ־hooks מבחוץ. כדי להריץ רק את המשחק:

1. התקינו תלויות: `npm install` (או `bun install`).
2. בחרו bundler, למשל Vite: `npm i -D vite @vitejs/plugin-react`
   והוסיפו `vite.config.ts` עם תוסף React ו־Tailwind CSS v4
   (`@tailwindcss/vite`), כי `theme.css` משתמש ב־`@import "tailwindcss"`.
3. החליפו שלוש נקודות חיבור ל-SDK של Muse:
   - `client/src/main.tsx` — החליפו את `spaceQueryClient`
     מ־`@hatch/space-sdk/client` ב־`new QueryClient()` רגיל
     מ־`@tanstack/react-query`.
   - `client/src/api.ts` — החליפו את `createActionClient` בקריאות
     `fetch` לשרת שלכם (ראו למטה), או ב־stub שמחזיר טבלה ריקה
     ונוכחות ריקה אם רוצים משחק אופליין לגמרי.
   - `client/src/theme.css` — הסירו את השורה
     `@import "tailwindcss-safe-area";` (חבילה של Muse) או החליפו
     אותה ב־CSS רגיל של safe-area.
4. הריצו `npx vite` ופתחו את הכתובת המקומית.

### מחוץ ל-Muse — טבלת מובילים ונוכחות חיה
צריך שרת קטן + מסד נתונים. כל הלוגיקה כבר כתובה ב־`server/src/actions.ts`
ו־`server/src/schema.ts`; מה שצריך להחליף הוא רק שכבת ה-SDK של Muse
(`defineAction`, `ctx.db`, `ctx.invalidateQueries`):

1. **מסד נתונים:** SQLite רגיל. צרו קובץ DB חדש והריצו עליו את
   המיגרציות שבתיקיית `drizzle/` לפי הסדר (0001 עד 0009), למשל עם
   `sqlite3 game.db < drizzle/0001_initial.sql` וכן הלאה.
   הטבלאות בפועל: `daily_scores` (טבלת מובילים יומית),
   `player_prefs` (דמות/כלי אחרונים לפי כינוי),
   `presence_sessions` (מי רוכב עכשיו). מיגרציות 0006–0009 הן שריד
   של ניסיון קודם — הטבלאות שהן יוצרות נמחקות ב־0009 ולא בשימוש.
2. **שרת:** כל שרת Node/Bun (למשל Hono או Express) עם Drizzle ORM
   מעל SQLite (`drizzle-orm/better-sqlite3` או `bun:sqlite`).
   ממשו חמישה endpoints שתואמים לפעולות ב־`actions.ts`:
   - `getLeaderboard` — טבלת היום (יום לפי Asia/Jerusalem)
   - `submitScore` — הוספת נקודות לכינוי (עם תקרות הבטיחות שבקוד)
   - `getPlayerPrefs` / `savePlayerPrefs` — זכירת דמות וכלי לפי כינוי
   - `syncPresence` — פעימת נוכחות: הלקוח שולח מיקום כמה פעמים
     בשנייה ומקבל את הרוכבים האחרים; שורות שלא עודכנו 12 שניות נמחקות
   הכי פשוט: endpoint אחד `POST /actions` שמקבל `{ action, args }`
   ומחזיר JSON — בדיוק החוזה ש־`client/src/api.ts` מצפה לו — ואז
   בלקוח מחליפים את `createActionClient` ב־`fetch` לאותו endpoint.
3. **הגדרות:** אין סודות ואין מפתחות API. ההגדרה היחידה שצריך היא
   נתיב קובץ ה־DB (למשל משתנה סביבה `DATABASE_PATH=./game.db`).
   שימו את קובץ ה־DB מחוץ ל־Git (הוא כבר ב־`.gitignore`).
4. **אימות:** אין חשבונות משתמשים — הזהות היא הכינוי שהשחקן מקליד,
   כמו בגרסה המקורית. תקרות הניקוד והניקוי של הכינוי כבר בקוד השרת.

## העלאה ל-Git

```bash
cd rochvim-be-arad
git init
git add .
git commit -m "רוכבים בערד — ייבוא ראשוני"
git remote add origin <כתובת-הריפו-שלכם>
git push -u origin main
```

`.gitignore` כבר מוציא `node_modules`, תוצרי בנייה, קבצי `.env`
וקבצי מסד נתונים.

## קרדיטים ורישוי

- נתוני המפה: © OpenStreetMap contributors, ברישיון ODbL —
  חובה לשמור את הייחוס שמופיע במשחק.
- המשחק: עמנואל אלדין.

## הרצה מלאה מחוץ ל-Muse (עם שרת) ✅

הגרסה הזו כוללת שרת עצמאי (`server/index.mjs`, Node 22+, בלי תלויות נוספות)
עם מסד נתונים מקומי (`server/game.db`, נוצר אוטומטית): טבלת מובילים יומית,
העדפות שחקן ונוכחות חיה — אותה לוגיקה כמו ב-Muse.

```
npm install
npm run build
npm start
```

ואז פותחים http://localhost:8080 — זה הכול. כדי שחברים ישחקו יחד,
מריצים את השרת על מחשב/שרת נגיש (למשל VPS) ומשתפים את הכתובת;
אפשר לשנות פורט עם `PORT=3000 npm start`.
