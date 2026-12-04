import { isValidIp, normalizeIp } from "./rate-limit";

describe("isValidIp", () => {
  it.each(["203.0.113.5", "2001:db8::1", "::ffff:203.0.113.5"])(
    "accepts %s",
    (ip) => {
      expect(isValidIp(ip)).toBe(true);
    },
  );

  it.each([
    "not-an-ip",
    "203.0.113.5:443",
    "[2001:db8::1]:443",
    "fe80::1%eth0",
    "",
  ])("rejects %s", (ip) => {
    expect(isValidIp(ip)).toBe(false);
  });
});

describe("normalizeIp", () => {
  it.each([
    ["2001:DB8:0::1", "2001:db8::1"],
    ["2001:0db8::0001", "2001:db8::1"],
    ["::ffff:203.0.113.5", "203.0.113.5"],
    ["203.0.113.5", "203.0.113.5"],
    ["::1.2.3.4", "::102:304"],
    ["0::1.2.3.4", "::102:304"],
    ["64:ff9b::1.2.3.4", "64:ff9b::102:304"],
    ["::FFFF:1.2.3.4", "1.2.3.4"],
  ])("normalizes %s to %s", (ip, expected) => {
    expect(normalizeIp(ip)).toEqual(expected);
  });
});
