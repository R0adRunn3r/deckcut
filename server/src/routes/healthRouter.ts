import { Router, type Request, type Response } from "express";

/** The client checks the body, so a static host answering every path with index.html is not mistaken for a server. */
const healthRouter = Router();

healthRouter.get("/", (_req: Request, res: Response) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({ ok: true, service: "deckcut" });
});

export { healthRouter };
