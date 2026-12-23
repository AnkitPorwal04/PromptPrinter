import "server-only";

import { promises as dns } from "node:dns";
import { isIP } from "node:net";

/** What is wrong with an endpoint address. Also the keys of `api.endpointAddress` in the dictionary. */
export type EndpointAddressProblem = "invalid" | "https_only" | "http_or_https" | "not_allowed" | "unresolved";

const PROBLEM_TEXT: Record<EndpointAddressProblem, string> = {
  invalid: "Invalid URL.",
  https_only: "Only https:// is supported.",
  http_or_https: "Only http:// and https:// are supported.",
  not_allowed: "This address is not allowed.",
  unresolved: "The address could not be resolved.",
};

/** The message is for the log. A user reads `problem` in their own language (api/settings/api-key). */
export class EndpointAddressError extends Error {
  constructor(readonly problem: EndpointAddressProblem) {
    super(PROBLEM_TEXT[problem]);
    this.name = "EndpointAddressError";
  }
}

/**
 * Blocks SSRF through addresses a user enters: the custom provider's baseUrl (BYOK). Checked before every request to it, in
 * server/llm/custom.ts (chat and the settings' test call) and in server/llm/analyze.ts (project memory). Any signed-in account may
 * set the address; the server must never reach its own network with it: cloud metadata (169.254.169.254), localhost, RFC1918 and
 * the like.
 *
 * The name is resolved and every address is checked, not only the one in the URL. `fetch` resolves again for the connection:
 * whoever controls their own DNS can swap the record in between (DNS rebinding). This check does not catch that; the connection
 * is not bound to the checked address.
 */
export async function assertPublicHttpsUrl(rawUrl: string): Promise<void> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new EndpointAddressError("invalid");
  }
  if (url.protocol !== "https:") {
    throw new EndpointAddressError("https_only");
  }

  const hostname = url.hostname.toLowerCase();
  // IPv6 literals keep their brackets in URL#hostname ("[::1]"), strip them
  // before treating the value as a bare address.
  const bareHost =
    hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;

  if (bareHost === "localhost" || bareHost.endsWith(".localhost")) {
    throw new EndpointAddressError("not_allowed");
  }

  // A literal IP in the URL, check directly, no DNS round trip needed.
  if (isIP(bareHost)) {
    if (isPrivateOrReservedIp(bareHost)) {
      throw new EndpointAddressError("not_allowed");
    }
    return;
  }

  let records: { address: string }[];
  try {
    records = await dns.lookup(bareHost, { all: true, verbatim: true });
  } catch {
    throw new EndpointAddressError("unresolved");
  }
  if (records.length === 0) {
    throw new EndpointAddressError("unresolved");
  }
  for (const { address } of records) {
    if (isPrivateOrReservedIp(address)) {
      throw new EndpointAddressError("not_allowed");
    }
  }
}

/**
 * The operator's model endpoint (`LLM_BASE_URL`, server/llm/config.ts). It comes from the environment, not from input, and is
 * still only trusted in single-instance operation (`selfHosted`, server/self-hosted.ts): then it may sit on the machine itself
 * (Ollama on `http://localhost:11434/v1`), in the own network or on the Docker host, and speak http. Without single-instance
 * operation the same check applies as for an endpoint a user enters.
 *
 * Users' endpoints (BYOK) never go through here, always through `assertPublicHttpsUrl`: otherwise any account of an own
 * installation could make the server send requests into the operator's network.
 */
export async function assertServerEndpointUrl(rawUrl: string, selfHosted: boolean): Promise<void> {
  if (!selfHosted) return assertPublicHttpsUrl(rawUrl);
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new EndpointAddressError("invalid");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new EndpointAddressError("http_or_https");
  }
}

function isPrivateOrReservedIp(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) return isPrivateIPv4(ip);
  if (version === 6) return isPrivateIPv6(ip);
  return true; // Unrecognized shape, fail closed.
}

/** A network range, split into the groups of its address (IPv4: 4 by 8 bits, IPv6: 8 by 16 bits). */
type Range = { network: number[]; prefix: number };

function parseRange(cidr: string, toGroups: (address: string) => number[] | null): Range {
  const [address, prefix] = cidr.split("/");
  const network = toGroups(address);
  if (!network) throw new Error(`Invalid network range: ${cidr}`);
  return { network, prefix: Number(prefix) };
}

/** The one comparison for both address kinds: every group lies in the piece the prefix leaves it. */
function inRange(address: number[], { network, prefix }: Range, groupBits: number): boolean {
  return network.every((group, i) => {
    // 1 if the prefix fixes the group completely, 2^groupBits if it no longer reaches it.
    const span = 2 ** Math.min(Math.max((i + 1) * groupBits - prefix, 0), groupBits);
    const first = group - (group % span);
    return address[i] >= first && address[i] <= first + span - 1;
  });
}

const octets = (ip: string) => ip.split(".").map(Number);

const BLOCKED_IPV4 = [
  "0.0.0.0/8", // this network
  "10.0.0.0/8", // privat (RFC 1918)
  "100.64.0.0/10", // CGNAT (RFC 6598)
  "127.0.0.0/8", // Loopback
  "169.254.0.0/16", // link-local, containing the cloud providers' metadata
  "172.16.0.0/12", // privat (RFC 1918)
  "192.0.0.0/24", // IETF-Protokollzuweisungen
  "192.0.2.0/24", // TEST-NET-1
  "192.168.0.0/16", // privat (RFC 1918)
  "198.18.0.0/15", // Benchmarks
  "198.51.100.0/24", // TEST-NET-2
  "203.0.113.0/24", // TEST-NET-3
  "224.0.0.0/3", // multicast (224 to 239), reserved and broadcast (240 to 255)
].map((cidr) => parseRange(cidr, octets));

function isPrivateIPv4(ip: string): boolean {
  const parts = octets(ip);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
  return BLOCKED_IPV4.some((range) => inRange(parts, range, 8));
}

/**
 * The eight 16-bit groups of an IPv6 address, or null if the form is wrong. The ranges are checked on the numbers, not on the
 * text: the same address can be written several ways ("::ffff:127.0.0.1", "::ffff:7f00:1", "0:0:0:0:0:ffff:7f00:1").
 */
function ipv6Groups(ip: string): number[] | null {
  let n = ip.toLowerCase().split("%")[0];
  const dotted = n.match(/^(.*:)(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (dotted) {
    const [a, b, c, d] = dotted.slice(2).map(Number);
    n = `${dotted[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const sides = n.split("::");
  if (sides.length > 2) return null;
  const toGroups = (side: string) => (side ? side.split(":").map((g) => parseInt(g, 16)) : []);
  const head = toGroups(sides[0]);
  const tail = sides.length === 2 ? toGroups(sides[1]) : [];
  const missing = 8 - head.length - tail.length;
  if (sides.length === 2 ? missing < 1 : missing !== 0) return null;
  const groups = [...head, ...new Array<number>(missing).fill(0), ...tail];
  return groups.some((g) => Number.isNaN(g) || g < 0 || g > 0xffff) ? null : groups;
}

/** The IPv4 address that sits in two groups of an IPv6 address. */
const embeddedIPv4 = (hi: number, lo: number) => [hi >> 8, hi & 0xff, lo >> 8, lo & 0xff].join(".");

/**
 * The address as a counter's identifier (server/security/rate-limit.ts): IPv6 as its /64 network, since a connection usually gets
 * a whole /64 and every address in it would otherwise be a fresh counter. ::ffff:a.b.c.d counts like the IPv4 address; everything
 * else (IPv4, "unknown") stays as it is.
 */
export function addressBucket(ip: string): string {
  const groups = ip.includes(":") ? ipv6Groups(ip) : null;
  if (!groups) return ip;
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) {
    return embeddedIPv4(groups[6], groups[7]);
  }
  return `${groups.slice(0, 4).map((g) => g.toString(16)).join(":")}::/64`;
}

const BLOCKED_IPV6 = [
  "fc00::/7", // Unique Local
  "fe80::/10", // Link-Local
  "fec0::/10", // Site-Local
  "ff00::/8", // Multicast
  "2001:db8::/32", // Dokumentation
  "100::/64", // Discard
  "64:ff9b:1::/48", // NAT64 for local use
  "3fff::/20", // Dokumentation (RFC 9637)
  "5f00::/16", // Segment Routing (SRv6), not globally reachable per IANA (RFC 9602)
].map((cidr) => parseRange(cidr, ipv6Groups));

/**
 * Ranges whose addresses carry an IPv4 address and count like it; `at` is the first of the two groups it sits in. ::/96 also
 * covers ::1 and ::, which fall into "this network" as 0.0.0.1 and 0.0.0.0.
 */
const IPV4_CARRIERS = (
  [
    ["::/96", 6], // IPv4-kompatibel
    ["::ffff:0:0/96", 6], // IPv4-gemappt
    ["64:ff9b::/96", 6], // NAT64
    ["2002::/16", 1], // 6to4
  ] as const
).map(([cidr, at]) => ({ range: parseRange(cidr, ipv6Groups), at }));

function isPrivateIPv6(ip: string): boolean {
  const groups = ipv6Groups(ip);
  if (!groups) return true; // Unrecognized shape, fail closed.
  if (BLOCKED_IPV6.some((range) => inRange(groups, range, 16))) return true;
  const carrier = IPV4_CARRIERS.find(({ range }) => inRange(groups, range, 16));
  return carrier ? isPrivateIPv4(embeddedIPv4(groups[carrier.at], groups[carrier.at + 1])) : false;
}
