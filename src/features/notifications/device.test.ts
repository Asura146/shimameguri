import { afterEach, expect, test, vi } from "vitest";
import { loadDevice } from "./device";

const ENDPOINT = "https://fcm.googleapis.com/fcm/send/a";
vi.mock("./api", () => ({ loadRegistration: async () => ({ publicKey: "key", endpoint: ENDPOINT }) }));

afterEach(() => vi.unstubAllGlobals());

/** 通知をオンにしてある端末。 */
function stubDevice(worker: object) {
  const registration = {
    active: {},
    installing: null,
    waiting: null,
    update: async () => {},
    pushManager: { getSubscription: async () => ({ endpoint: ENDPOINT }) },
    ...worker,
  };
  vi.stubGlobal("navigator", { serviceWorker: { getRegistration: async () => registration } });
  vi.stubGlobal("window", { PushManager: {}, Notification: {} });
  vi.stubGlobal("Notification", { permission: "granted" });
  return registration;
}

test("最新の版が動いていれば、登録のとおりにオンと出す", async () => {
  stubDevice({});
  expect(await loadDevice()).toEqual({ status: "on" });
});

test("新しい版が「更新」を待っている間は、オンにしてあっても更新を案内する", async () => {
  stubDevice({ waiting: {} });
  expect(await loadDevice()).toEqual({ status: "outdated" });
});

test("開いたあとに見つかった新しい版も、更新を案内する", async () => {
  const registration = stubDevice({});
  registration.update = async () => {
    Object.assign(registration, { installing: {} });
  };
  expect(await loadDevice()).toEqual({ status: "outdated" });
});

test("新しい版を確かめられなくても、通知の設定は使える", async () => {
  stubDevice({ update: () => Promise.reject(new Error("圏外")) });
  expect(await loadDevice()).toEqual({ status: "on" });
});

test("初めて開いて準備が終わっていないときは、待ってもらう", async () => {
  stubDevice({ active: null, installing: {} });
  expect(await loadDevice()).toEqual({ status: "preparing" });
});
