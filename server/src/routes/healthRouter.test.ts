import { describe, it, expect } from 'vitest';
import request from "supertest";
import express from "express";
import { healthRouter } from "./healthRouter";

describe("GET /api/health", () => {
    it("answers with a body the client can recognise", async () => {
        const app = express();
        app.use("/api/health", healthRouter);

        const res = await request(app).get("/api/health").expect(200);

        expect(res.body).toEqual({ ok: true, service: "deckcut" });
        expect(res.headers["cache-control"]).toBe("no-store");
    });
});
