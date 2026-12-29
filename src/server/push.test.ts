import { createECDH } from "node:crypto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { isPushEndpoint } from "./push-hosts";

describe("isPushEndpoint", () => {
  test.each([
    "https://fcm.googleapis.com/fcm/send/abc:def",
    "https://web.push.apple.com/QGuQyavXutnMH",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://wns2-by3p.notify.windows.com/w/?token=abc",
  ])("ブラウザの通知のサービスには送る: %s", (endpoint) => {
    expect(isPushEndpoint(endpoint)).toBe(true);
  });

  test.each([
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://192.168.1.1/",
    "https://localhost/",
    "https://fcm.googleapis.com.example.com/",
    "https://evilpush.apple.com/",
    "https://fcm.googleapis.com:8443/",
    "https://fcm.googleapis.com@192.168.1.1/",
    "文字",
  ])("ほかのところには送らない: %s", (endpoint) => {
    expect(isPushEndpoint(endpoint)).toBe(false);
  });
});

describe("pushKeys", () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.unstubAllEnvs());
  const keysFor = async (secret: string) => {
    vi.stubEnv("BETTER_AUTH_SECRET", secret);
    vi.resetModules();
    return (await import("./push")).pushKeys();
  };

  test("起動し直しても同じ鍵になり、署名鍵を変えると変わる", async () => {
    const first = await keysFor("secret-a");
    expect(await keysFor("secret-a")).toEqual(first);
    expect((await keysFor("secret-b")).publicKey).not.toBe(first.publicKey);
  });

  test("公開鍵と秘密鍵が組になっていて、ブラウザに渡せる長さになる", async () => {
    const { publicKey, privateKey } = await keysFor("secret-a");
    const curve = createECDH("prime256v1");
    curve.setPrivateKey(privateKey, "base64url");
    expect(curve.getPublicKey("base64url")).toBe(publicKey);
    expect(Buffer.from(publicKey, "base64url")).toHaveLength(65);
  });
});
