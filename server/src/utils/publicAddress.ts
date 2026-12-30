import type { LookupAddressEntry } from "axios";
import dns from "dns";
import net from "net";

const NOT_PUBLIC = new net.BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8], // Unspecified
  ["10.0.0.0", 8], // Private
  ["100.64.0.0", 10], // Shared by a provider's customers
  ["127.0.0.0", 8], // Loopback
  ["169.254.0.0", 16], // Link-local
  ["172.16.0.0", 12], // Private
  ["192.0.0.0", 24], // Protocol assignments
  ["192.168.0.0", 16], // Private
  ["198.18.0.0", 15], // Benchmarks
  ["224.0.0.0", 3], // Multicast, reserved, broadcast
] as const) NOT_PUBLIC.addSubnet(address, prefix, "ipv4");
NOT_PUBLIC.addSubnet("2001::", 23, "ipv6"); // Protocol assignments, with Teredo
NOT_PUBLIC.addSubnet("2002::", 16, "ipv6"); // 6to4, which embeds an IPv4 address

// Leaves out loopback, link-local, unique-local, multicast and IPv4-mapped addresses
const GLOBAL_IPV6 = new net.BlockList();
GLOBAL_IPV6.addSubnet("2000::", 3, "ipv6");

export function isPublicAddress(address: string): boolean {
  const version = net.isIP(address);
  if (version === 4) return !NOT_PUBLIC.check(address, "ipv4");
  if (version === 6) return GLOBAL_IPV6.check(address, "ipv6") && !NOT_PUBLIC.check(address, "ipv6");
  return false;
}

/** Whether the URL is http(s) and not a literal non-public address. A host name is only judged by publicOnly.lookup. */
export function isPublicUrl(url: string): boolean {
  if (!URL.canParse(url)) return false;
  const { protocol, hostname } = new URL(url);
  if (protocol !== "http:" && protocol !== "https:") return false;
  const host = hostname.replace(/^\[|\]$/g, "");
  return net.isIP(host) === 0 || isPublicAddress(host);
}

/**
 * Axios settings that connect only to public addresses, on every redirect too. The first URL must pass isPublicUrl.
 * The connection uses the addresses lookup returns, so a second DNS answer cannot change them.
 */
export const publicOnly = {
  // An HTTP proxy would resolve the names itself
  proxy: false as const,
  lookup(hostname: string, _options: object, done: (error: Error | null, addresses: LookupAddressEntry[]) => void) {
    dns.lookup(hostname, { all: true }, (error, found) => {
      if (error) return done(error, []);
      const addresses = found.filter(({ address }) => isPublicAddress(address)) as LookupAddressEntry[];
      done(addresses.length ? null : new Error(`${hostname} has no public address`), addresses);
    });
  },
  // Node does not call lookup for a literal address
  beforeRedirect(options: Record<string, unknown>) {
    if (!isPublicUrl(String(options.href))) throw new Error("Redirect to an address that is not public");
  },
};
