import compression from "compression";
import cors from "cors";
import express from "express";
import { fileURLToPath } from "url";
import { archidektRouter } from "./routes/archidektRouter.js";
import { moxfieldRouter } from "./routes/moxfieldRouter.js";
import { imageRouter } from "./routes/imageRouter.js";
import { mpcAutofillRouter } from "./routes/mpcAutofillRouter.js";
import { shareRouter, cleanupExpiredShares } from "./routes/shareRouter.js";
import { healthRouter } from "./routes/healthRouter.js";
import { relayRouter } from "./routes/relayRouter.js";
import { RELAY_RULES } from "../../shared/relay/rules.generated.js";
import { initDatabase } from "./db/db.js";

initDatabase();

cleanupExpiredShares();
setInterval(() => cleanupExpiredShares(), 60 * 60 * 1000); // Every hour

// The dev client, which calls this server directly only in `npm run electron:dev`
const DEV_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173"];
// The packaged desktop app's page is a file. A sandboxed frame of any site has the origin "null" too
const DESKTOP_ORIGINS = ["null", "file://"];

/** Port 0 picks a free port. Returns the actual port. */
export function startServer(port: number = 3001): Promise<number> {
  const app = express();
  app.set('etag', false);

  // Must be mounted before cors and compression: the relay sets its own CORS headers and streams its answers
  const origins = process.env.APP_ORIGINS?.split(",").map((site) => site.trim().replace(/\/$/, "")).filter(Boolean);
  app.use("/api/relay", relayRouter({ rules: RELAY_RULES, origins: origins?.length ? origins : "any" }));

  app.use(cors({
    origin: [...DEV_ORIGINS, ...(process.versions.electron ? DESKTOP_ORIGINS : []), ...(origins ?? [])],
    methods: ["GET", "POST", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    maxAge: 86400,
  }));

  app.use(compression({
    filter: (req, res) => {
      // Compression would buffer server-sent events
      if (res.getHeader('Content-Type')?.toString().includes('text/event-stream')) {
        return false;
      }
      return compression.filter(req, res);
    },
  }));

  app.use(express.json({ limit: "1mb" }));
  app.use("/api/health", healthRouter);
  app.use("/api/archidekt", archidektRouter);
  app.use("/api/moxfield", moxfieldRouter);
  app.use("/api/cards/images", imageRouter);
  app.use("/api/mpcfill", mpcAutofillRouter);
  app.use("/api/share", shareRouter);

  return new Promise((resolve, reject) => {
    const server = app.listen(port, process.env.HOST || "127.0.0.1", (error) => {
      if (error) return reject(error);
      const addr = server.address();
      const actualPort = typeof addr === "string" ? port : addr?.port || port;
      console.log(`Server listening on port ${actualPort}`);
      resolve(actualPort);
    });
  });
}

// Listen only when run directly: Electron imports this module and calls startServer itself
const __filename = fileURLToPath(import.meta.url);
if (process.argv[1] === __filename) {
  const PORT = Number(process.env.PORT || 3001);
  startServer(PORT);
}

async function handleShutdown(signal: string): Promise<void> {
  console.log(`\n[Server] ${signal} received. Shutting down gracefully...`);
  try {
    const { closeDatabase } = await import("./db/db.js");
    closeDatabase();
    console.log("[Server] Cleanup complete. Exiting.");
    process.exit(0);
  } catch (error) {
    console.error("[Server] Error during shutdown:", error);
    process.exit(1);
  }
}

process.on("SIGTERM", () => handleShutdown("SIGTERM"));
process.on("SIGINT", () => handleShutdown("SIGINT"));
