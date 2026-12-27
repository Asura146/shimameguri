import { describe, expect, it } from "vitest";
import { openData, openPage, type PageSources } from "./open-page";

const never = () => new Promise<Response>(() => {});
const offline = () => Promise.reject(new TypeError("Failed to fetch"));
const respond = (body: string, status = 200) => () => Promise.resolve(new Response(body, { status }));

const open = async (pathname: string, fromNetwork: PageSources["fromNetwork"]) => {
  const pages: Record<string, string> = { "/": "保存した画面", "/offline": "圏外の画面" };
  const response = await openPage(pathname, {
    saved: async (path) => (path in pages ? new Response(pages[path]) : undefined),
    fromNetwork,
    timeout: 20,
  });
  return response.text();
};

describe("openPage", () => {
  it("通信できれば、保存した画面より新しいものを出す", async () => {
    expect(await open("/", respond("新しい画面"))).toBe("新しい画面");
  });

  it("圏外なら保存した画面を出す", async () => {
    expect(await open("/", offline)).toBe("保存した画面");
  });

  it("応答が返ってこなければ、見切りをつけて保存した画面を出す", async () => {
    expect(await open("/", never)).toBe("保存した画面");
  });

  it.each([502, 504, 522, 530])("サーバが止まっていれば(%i)保存した画面を出す", async (status) => {
    expect(await open("/", respond("Cloudflare のエラー", status))).toBe("保存した画面");
  });

  it.each([404, 500])("アプリが返したエラー(%i)は隠さない", async (status) => {
    expect(await open("/", respond("エラー", status))).toBe("エラー");
  });

  it("保存していない画面は、圏外なら圏外の画面を出す", async () => {
    expect(await open("/events/1", offline)).toBe("圏外の画面");
  });

  it("保存していない画面は、遅くても待つ", async () => {
    const slow = () => new Promise<Response>((resolve) => setTimeout(() => resolve(new Response("遅い画面")), 60));
    expect(await open("/events/1", slow)).toBe("遅い画面");
  });
});

describe("openData", () => {
  it("届いた応答はそのまま返す", async () => {
    expect(await (await openData(respond("データ"), 20)).text()).toBe("データ");
  });

  it.each([
    ["圏外", offline],
    ["応答なし", never],
  ])("%sなら失敗にして、画面を開き直させる", async (_label, fromNetwork) => {
    expect((await openData(fromNetwork, 20)).type).toBe("error");
  });
});
