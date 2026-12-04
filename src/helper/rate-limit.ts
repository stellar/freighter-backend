import { isIP } from "net";
import { FastifyRequest } from "fastify";

export const INVALID_IP_RATE_LIMIT_KEY = "invalid-ip";

// proxy-addr returns the forwarded value verbatim, even when it isn't an IP.
export const isValidIp = (ip: string): boolean => isIP(ip) !== 0;

// Unparseable values share one bucket, so a forged header can't get a fresh limit per request.
export const rateLimitKey = (request: FastifyRequest): string =>
  isValidIp(request.ip) ? request.ip : INVALID_IP_RATE_LIMIT_KEY;
