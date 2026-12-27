import { expect, test } from "vitest";
import { checkSession } from "./check-session";
import { parseUser } from "./current-user";

const respond = (status: number, body = "{}") => async () => new Response(body, { status });

test("ログインしていれば、その人を返す", async () => {
  expect(await checkSession(respond(200, '{"id":"1","name":"持ち主"}'))).toEqual({ id: "1", name: "持ち主" });
});

test("サーバが拒否したときだけ、ログアウトとして扱う", async () => {
  expect(await checkSession(respond(401))).toBeNull();
});

test.each([500, 502, 530])("サーバの不調(%i)ではログアウトさせない", async (status) => {
  expect(await checkSession(respond(status))).toBe("unknown");
});

test("圏外や、会場の Wi-Fi のログイン画面が返ってきたときもログアウトさせない", async () => {
  expect(await checkSession(() => Promise.reject(new TypeError("Failed to fetch")))).toBe("unknown");
  expect(await checkSession(respond(200, "<html>"))).toBe("unknown");
});

test("端末に覚えた内容が壊れていたら、ログインしていないとみなす", () => {
  expect(parseUser('{"id":"1","name":"持ち主"}')).toEqual({ id: "1", name: "持ち主" });
  expect([null, "", "{", "null", '{"id":1}'].map(parseUser)).toEqual([null, null, null, null, null]);
});
