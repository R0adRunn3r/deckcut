/**
 * The relay as a route of this server: the invented game's pictures and data
 * from a source running here, kept as files, with the refusals of the public
 * relay. The relay's own rules are tested in relay/relay.test.ts.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import express from "express";
import fs from "fs";
import os from "os";
import path from "path";
import { createServer, type Server } from "http";
import type { AddressInfo } from "net";
import { pathToFileURL } from "url";
import request from "supertest";
import type { RelayRule } from "../../../shared/relay/types.js";
import { folderShelf, relayRouter, type RelayRouterOptions } from "./relayRouter.js";

const PICTURE = "https://pictures.lantern-tide.example/cards/HB1-001.webp";
const DATA = "https://data.lantern-tide.example/cards.json?page=1";
const INVENTED = path.resolve(import.meta.dirname, "../../../client/src/games/invented");
const FIXTURE = path.join(INVENTED, "fixtures/cards.page-1.json");

const WEBP = Buffer.concat([Buffer.from("RIFF\x01\x02\x03\x04WEBP"), Buffer.alloc(100_000, 7)]);
let rules: readonly RelayRule[];

let source: Server;
let asked: { url: string; headers: Record<string, unknown> }[] = [];
let folder: string;

beforeAll(async () => {
  // Not a literal path: the client's files are not part of what the server's type check reads
  rules = (await import(pathToFileURL(path.join(INVENTED, "description.testutil.ts")).href)).lanternIndex.relay;
  source = createServer((req, res) => {
    asked.push({ url: req.url!, headers: req.headers });
    if (req.url === "/data.lantern-tide.example/cards.json?page=1") {
      res.setHeader("Content-Type", "application/json");
      fs.createReadStream(FIXTURE).pipe(res);
    } else if (req.url!.endsWith("HB1-002.webp")) {
      res.writeHead(302, { Location: "https://elsewhere.example/HB1-002.webp" }).end();
    } else if (req.url!.endsWith("HB1-003.webp")) {
      res.setHeader("Content-Type", "text/html");
      res.end("<!doctype html><title>No such card</title>");
    } else if (req.url!.endsWith("HB1-004.webp")) {
      // Breaks off in the middle, without having said how long it is
      res.write(WEBP);
      setTimeout(() => res.destroy(), 50);
    } else {
      // Labelled as something else, as one source does
      res.setHeader("Content-Type", "image/jpeg");
      res.end(WEBP);
    }
  });
  await new Promise<void>((resolve) => source.listen(0, "127.0.0.1", resolve));
});
afterAll(() => new Promise((resolve) => source.close(resolve)));

beforeEach(() => {
  asked = [];
  folder = fs.mkdtempSync(path.join(os.tmpdir(), "deckcut-relay-"));
});
afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

/** Every address goes to the source above, its host as the first part of the path */
const toSource: RelayRouterOptions["fetch"] = (address, init) => {
  const url = new URL(address);
  return fetch(`http://127.0.0.1:${(source.address() as AddressInfo).port}/${url.hostname}${url.pathname}${url.search}`, init);
};
function server(options: Partial<RelayRouterOptions> = {}) {
  const app = express();
  app.use("/api/relay", relayRouter({ rules, folder, fetch: toSource, ...options }));
  return request(app);
}
const at = (address: string) => `/api/relay?url=${encodeURIComponent(address)}`;
const filesIn = (name: string) => (fs.existsSync(path.join(folder, name)) ? fs.readdirSync(path.join(folder, name)) : []);
async function until(what: () => boolean) {
  for (let i = 0; i < 100 && !what(); i++) await new Promise((resolve) => setTimeout(resolve, 20));
  expect(what()).toBe(true);
}

describe("the relay's route", () => {
  it("gives a picture as what it is, and asks for it a single time, also after a new start", async () => {
    const first = await server().get(at(PICTURE)).set("Origin", "http://localhost:5173").set("Cookie", "a=b");
    expect(first.status).toBe(200);
    expect(first.headers).toMatchObject({ "content-type": "image/webp", "access-control-allow-origin": "*", "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff", "x-relay-cache": "MISS" });
    expect(Buffer.compare(first.body, WEBP)).toBe(0);
    await until(() => filesIn("once").some((name) => !name.endsWith(".part")));

    const second = await server().get(at(PICTURE));
    expect(second.headers).toMatchObject({ "content-type": "image/webp", "x-relay-cache": "HIT" });
    expect(Buffer.compare(second.body, WEBP)).toBe(0);
    expect(asked).toHaveLength(1);
    expect(asked[0].url).toBe("/pictures.lantern-tide.example/cards/HB1-001.webp");
    expect(asked[0].headers["user-agent"]).toBe("DeckcutRelay/1.0");
    for (const name of ["origin", "referer", "cookie"]) expect(asked[0].headers).not.toHaveProperty(name);
  });

  it("gives data as it is at the source", async () => {
    const answer = await server().get(at(DATA));
    expect(answer.status).toBe(200);
    expect(answer.headers["content-type"]).toBe("application/json; charset=utf-8");
    expect(answer.body).toEqual(JSON.parse(fs.readFileSync(FIXTURE, "utf-8")));
  });

  it("refuses what no rule describes without asking anyone", async () => {
    const relay = server();
    for (const [address, error] of [
      ["https://example.org/a.png", "host-not-allowed"],
      ["https://pictures.lantern-tide.example/admin", "path-not-allowed"],
      [`${DATA}&x=1`, "query-not-allowed"],
    ]) {
      const answer = await relay.get(at(address));
      expect([answer.status, answer.body.error]).toEqual([403, error]);
    }
    expect((await relay.get(at("http://127.0.0.1:3001/api/health"))).status).toBe(400);
    expect((await relay.get("/api/relay")).status).toBe(400);
    expect((await relay.post(at(PICTURE)).send({})).status).toBe(405);
    expect((await relay.delete(at(PICTURE))).status).toBe(405);
    expect((await relay.get(`/api/relay/more?url=${encodeURIComponent(PICTURE)}`)).status).toBe(404);
    expect(asked).toEqual([]);
  });

  it("follows no redirect elsewhere and gives no page for a picture", async () => {
    const relay = server();
    const redirected = await relay.get(at(PICTURE.replace("001", "002")));
    expect([redirected.status, redirected.body]).toEqual([502, { error: "redirect-refused", status: 302 }]);
    const page = await relay.get(at(PICTURE.replace("001", "003")));
    expect([page.status, page.body.error]).toEqual([404, "not-found"]);
    expect(asked).toHaveLength(2);
    expect(filesIn("once")).toEqual([]);
  });

  it("an answer that breaks off is seen to break off, and is not kept", async () => {
    await expect(server().get(at(PICTURE.replace("001", "004")))).rejects.toThrow();
    expect(filesIn("once")).toEqual([]);
  });

  it("can be for some sites only", async () => {
    const relay = server({ origins: ["https://app.example"] });
    expect((await relay.get(at(PICTURE)).set("Origin", "https://other.example")).status).toBe(403);
    expect(asked).toEqual([]);
    expect((await relay.get(at(PICTURE)).set("Origin", "https://app.example")).status).toBe(200);
  });

  it("leaves a host alone for an hour, also after a new start", async () => {
    let calls = 0;
    const refusing: RelayRouterOptions["fetch"] = async () => {
      calls++;
      return new Response("", { status: 429 });
    };
    expect((await server({ fetch: refusing }).get(at(PICTURE))).body).toEqual({ error: "paused", status: 429 });
    const again = await server({ fetch: refusing }).get(at(PICTURE));
    expect([again.status, again.body.error]).toEqual([503, "paused"]);
    expect(Number(again.headers["retry-after"])).toBeGreaterThan(3500);
    expect(calls).toBe(1);
  });
});

describe("what is kept in a folder", () => {
  it("goes a week after it is out of date, and never when it is for good", async () => {
    const shelf = folderShelf(folder);
    const week = 7 * 24 * 60 * 60 * 1000;
    const body = new Uint8Array([1, 10, 2]);
    await shelf.put("old", { status: 200, type: "image/png", at: Date.now() - 2 * week, version: "", body }, 60);
    await shelf.put("new", { status: 200, type: "image/png", at: Date.now(), version: "", body }, 60);
    await shelf.put("good", { status: 200, type: "image/png", at: 0, version: "7", body }, null);
    for (const name of fs.readdirSync(folder)) fs.utimesSync(path.join(folder, name), 0, 0);
    await shelf.sweep();
    expect(await shelf.get("old")).toBeNull();
    expect((await shelf.get("new"))?.body).toEqual(body);
    expect(await shelf.get("good")).toMatchObject({ status: 200, type: "image/png", at: 0, version: "7", body });
    expect(await shelf.get("none")).toBeNull();
  });
});
