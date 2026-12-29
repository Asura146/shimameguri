import { expect, test } from "vitest";
import { isRefused } from "./api-client";

const respond = (status: number, type = "application/json") => ({ status, headers: new Headers({ "Content-Type": type }) });

test("権限がなくなったときも、送り直しても通らないと見なす", () => {
  expect([400, 403, 404, 413].map((status) => isRefused(respond(status)))).toEqual([true, true, true, true]);
  expect([401, 500, 503].map((status) => isRefused(respond(status)))).toEqual([false, false, false]);
});

test("アプリのサーバではないところのエラー画面では、記録を諦めない", () => {
  expect(isRefused(respond(403, "text/html"))).toBe(false);
});
