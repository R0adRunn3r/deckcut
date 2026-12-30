import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import axios from "axios";
import { createServer, type Server } from "http";
import type { AddressInfo } from "net";
import { isPublicAddress, isPublicUrl, publicOnly } from "./publicAddress.js";

describe("isPublicAddress", () => {
    it.each([
        "0.0.0.0", "10.1.2.3", "100.64.0.1", "127.0.0.1", "127.255.0.1", "169.254.169.254", "172.16.0.1", "172.31.255.255", "192.168.0.1", "224.0.0.1", "255.255.255.255",
        "::", "::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "::ffff:7f00:1", "::127.0.0.1", "64:ff9b::7f00:1", "fe80::1", "fc00::1", "fd12:3456::1", "ff02::1",
        "2002:7f00:1::", "2001:0:7f00:1::", "not an address", "",
    ])("refuses %s", (address) => expect(isPublicAddress(address)).toBe(false));

    it.each(["1.1.1.1", "9.255.255.255", "172.15.0.1", "172.32.0.1", "192.167.0.1", "2606:4700::1111", "2a00:1450:4001::200e"])(
        "accepts %s", (address) => expect(isPublicAddress(address)).toBe(true));
});

describe("isPublicUrl", () => {
    it("accepts http and https only", () => {
        expect(isPublicUrl("https://pictures.example/a.png")).toBe(true);
        expect(isPublicUrl("http://1.1.1.1/a.png")).toBe(true);
        expect(isPublicUrl("ftp://pictures.example/a.png")).toBe(false);
        expect(isPublicUrl("file:///etc/hosts")).toBe(false);
        expect(isPublicUrl("/a.png")).toBe(false);
    });
});

describe("publicOnly", () => {
    let inside: Server;
    let port: number;
    let asked: string[];
    let to: string;

    beforeAll(async () => {
        inside = createServer((req, res) => {
            asked.push(`${req.headers.host}${req.url}`);
            if (req.url === "/start") res.writeHead(302, { Location: to }).end();
            else res.end("inside");
        });
        await new Promise<void>((resolve) => inside.listen(0, "127.0.0.1", resolve));
        port = (inside.address() as AddressInfo).port;
    });
    beforeEach(() => { asked = []; });
    afterAll(() => new Promise((resolve) => inside.close(resolve)));

    // Stands in for a public host: only "start.example" is let through to the server above
    const lookup: typeof publicOnly.lookup = (name, options, done) =>
        name === "start.example" ? done(null, [{ address: "127.0.0.1", family: 4 }]) : publicOnly.lookup(name, options, done);
    const follow = (location: string) => {
        to = location;
        return axios.get(`http://start.example:${port}/start`, { ...publicOnly, lookup });
    };

    it("follows a redirect to an allowed host", async () => {
        expect((await follow(`http://start.example:${port}/picture`)).data).toBe("inside");
    });

    it.each([["address", "127.0.0.1"], ["name", "localhost"]])("stops at a redirect to a local %s", async (_kind, host) => {
        await expect(follow(`http://${host}:${port}/secret`)).rejects.toThrow(/public/);
        expect(asked).toEqual([`start.example:${port}/start`]);
    });
});
