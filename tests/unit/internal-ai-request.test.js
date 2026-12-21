import { describe, expect, it } from "vitest";
import { internalRequestStatus } from "../../functions/internal-request.js";

const demonstrationToken = "fixture-token-only-for-internal-route-test";
const post = (headers = {}) => ({ method: "POST", headers });

describe("internal AI request boundary", () => {
  it("allows an authenticated service request", () => {
    expect(internalRequestStatus(post({ authorization: "Bearer " + demonstrationToken }), demonstrationToken)).toBe(200);
  });
  it("does not run without a configured service credential", () => {
    expect(internalRequestStatus(post(), "")).toBe(503);
    expect(internalRequestStatus(post(), demonstrationToken)).toBe(401);
  });
  it("requires a server-side POST instead of a browser or read request", () => {
    const headers = { authorization: "Bearer " + demonstrationToken };
    expect(internalRequestStatus(post({ ...headers, origin: "https://synthetic.example.com" }), demonstrationToken)).toBe(403);
    expect(internalRequestStatus({ method: "GET", headers }, demonstrationToken)).toBe(405);
  });
});
