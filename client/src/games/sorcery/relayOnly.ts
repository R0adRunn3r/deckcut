/** Files the relay may fetch. Imported only by games/relayRules.test.ts, which writes the relay's rules; never by the app. */
import pictures from "./data/pictures.json";

export const only: readonly string[] = [...new Set(Object.values(pictures).map(([file]) => String(file)))];
