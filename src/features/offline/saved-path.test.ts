import { expect, test } from "vitest";
import { parseSavedPath } from "./saved-path";

const event = "3f2b8c1e-0000-4000-8000-000000000001";
const circle = "3f2b8c1e-0000-4000-8000-000000000002";

test("圏外でも開く画面を見分け、ID を読む", () => {
  expect(parseSavedPath(`/events/${event}`)).toEqual({ eventId: event, screen: "event" });
  expect(parseSavedPath(`/events/${event}/today`)).toEqual({ eventId: event, screen: "today" });
  expect(parseSavedPath(`/events/${event}/purchases/`)).toEqual({ eventId: event, screen: "purchases" });
  expect(parseSavedPath(`/events/${event}/impulse`)).toEqual({ eventId: event, screen: "impulse" });
  expect(parseSavedPath(`/events/${event}/map`)).toEqual({ eventId: event, screen: "map" });
  expect(parseSavedPath(`/events/${event}/errands`)).toEqual({ eventId: event, screen: "errands" });
  expect(parseSavedPath(`/events/${event}/circles/${circle}`)).toEqual({
    eventId: event,
    circleId: circle,
    screen: "circle",
  });
});

test.each(["/", "/events/new", `/events/${event}/edit`, `/events/${event}/impulse/${circle}`, `/events/${event}/map/new`, `/events/${event}/purchases/${circle}/errand`, `/events/${event}/circles/new`, `/events/${event}/circles/${circle}/edit`, "/saved"])(
  "登録や編集などの画面(%s)は対象にしない",
  (pathname) => {
    expect(parseSavedPath(pathname)).toBeNull();
  },
);
