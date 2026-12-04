import { isIP } from "net";
import ipaddr from "ipaddr.js";
import { FastifyRequest } from "fastify";

export const INVALID_IP_RATE_LIMIT_KEY = "invalid-ip";

// proxy-addr returns the forwarded value verbatim, even when it isn't an IP.
// isIP accepts IPv6 zone IDs ("%eth0"), which a client could vary freely.
export const isValidIp = (ip: string): boolean =>
  isIP(ip) !== 0 && !ip.includes("%");

// One key per address, however it is spelled (case, zero padding, IPv4-mapped IPv6).
// URL canonicalizes IPv6 forms ipaddr.js 1.x can't parse (dotted tails like "::1.2.3.4").
export const normalizeIp = (ip: string): string => {
  const canonical =
    isIP(ip) === 6 ? new URL(`http://[${ip}]`).hostname.slice(1, -1) : ip;
  try {
    return ipaddr.process(canonical).toString();
  } catch {
    return canonical;
  }
};

// Unparseable values share one bucket, so a forged header can't get a fresh limit per request.
export const rateLimitKey = (request: FastifyRequest): string =>
  isValidIp(request.ip) ? normalizeIp(request.ip) : INVALID_IP_RATE_LIMIT_KEY;
