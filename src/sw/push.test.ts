import { describe, expect, test, vi } from "vitest";
import { openFromNotification, readMessage } from "./push";

const ORIGIN = "https://shima.example.com";

describe("readMessage", () => {
  test("届いた内容をそのまま使う", () => {
    const message = { title: "見出し", body: "本文", url: "/events/1/errands", tag: "errand-1" };
    expect(readMessage(JSON.stringify(message))).toEqual(message);
  });

  test.each([undefined, "", "壊れた内容"])("読めなくても(%s)、出すものがある", (text) => {
    expect(readMessage(text)).toMatchObject({ title: "しまめぐり", url: "/" });
  });
});

describe("openFromNotification", () => {
  const open = async (client?: { focus: () => Promise<unknown>; navigate: (url: string) => Promise<unknown> }) => {
    const openWindow = vi.fn(async () => null);
    const matchAll = vi.fn(async () => (client ? [client] : []));
    await openFromNotification("/events/1/errands", { matchAll, openWindow } as unknown as Clients, ORIGIN);
    return openWindow;
  };

  test("アプリが開いていれば、その画面を移す", async () => {
    const client = { focus: vi.fn(async () => {}), navigate: vi.fn(async () => ({})) };
    expect(await open(client)).not.toHaveBeenCalled();
    expect(client.focus).toHaveBeenCalled();
    expect(client.navigate).toHaveBeenCalledWith(`${ORIGIN}/events/1/errands`);
  });

  test("開いていなければ、新しく開く", async () => {
    expect(await open()).toHaveBeenCalledWith(`${ORIGIN}/events/1/errands`);
  });

  test("開いている画面を移せなければ、新しく開く", async () => {
    const client = { focus: async () => {}, navigate: () => Promise.reject(new TypeError("移れない")) };
    expect(await open(client)).toHaveBeenCalledWith(`${ORIGIN}/events/1/errands`);
  });
});
