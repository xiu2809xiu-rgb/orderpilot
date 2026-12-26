import { describe, expect, it } from "vitest";
import {
  isLoopbackHost,
  isPlainHttpsUrl,
  isPlainHttpUrl,
} from "./url-rules.js";

describe("url rules", () => {
  it("accepts plain http and https and refuses a user name or another scheme", () => {
    expect(isPlainHttpUrl("http://host/x")).toBe(true);
    expect(isPlainHttpUrl("https://host/x")).toBe(true);
    expect(isPlainHttpUrl("https://user:pw@host/x")).toBe(false);
    expect(isPlainHttpUrl("ftp://host/x")).toBe(false);
    expect(isPlainHttpUrl("not a url")).toBe(false);
  });

  it("accepts only https for the https rule", () => {
    expect(isPlainHttpsUrl("https://host/x")).toBe(true);
    expect(isPlainHttpsUrl("http://host/x")).toBe(false);
    expect(isPlainHttpsUrl("https://u@host/x")).toBe(false);
  });

  it("knows the loopback hosts", () => {
    for (const host of ["localhost", "127.0.0.1", "127.9.9.9", "[::1]"])
      expect(isLoopbackHost(host)).toBe(true);
    for (const host of ["mock-business-central", "10.0.0.1", "127.0.0.1.evil"])
      expect(isLoopbackHost(host)).toBe(false);
  });
});
