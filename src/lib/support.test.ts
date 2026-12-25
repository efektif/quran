import { describe, expect, it } from "vitest";

import { trustedUrl } from "./support";

describe("trustedUrl", () => {
  it("accepts https URLs on the host and its subdomains", () => {
    expect(trustedUrl("https://pay.piti.id/pay/abc", "piti.id")).toBe(
      "https://pay.piti.id/pay/abc",
    );
    expect(trustedUrl("https://t.me/morizkay", "t.me")).toBe("https://t.me/morizkay");
  });

  it("rejects other schemes, lookalike hosts and garbage", () => {
    for (const value of [
      undefined,
      "",
      "not a url",
      "http://pay.piti.id/x",
      "javascript:alert(1)",
      "https://evilpiti.id/x",
      "https://piti.id.evil.com/x",
    ]) {
      expect(trustedUrl(value, "piti.id")).toBeNull();
    }
  });
});
