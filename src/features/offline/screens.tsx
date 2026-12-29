import { type ReactNode, Suspense } from "react";
import { CirclePage } from "@/features/circles/circle-detail";
import { ErrandsPage } from "@/features/errands/errands-page";
import { EventHome } from "@/features/events/event-home";
import { EventChildBackLink, EventHomeBackLink } from "@/features/groups/event-back-link";
import { ImpulsePage, TodayBackLink } from "@/features/impulse/impulse-page";
import { MapPage } from "@/features/maps/map-page";
import { PurchaseListPage } from "@/features/purchases/purchase-list";
import { TodayListPage } from "@/features/today/today-list";

// 圏外でも開く画面。ふつうの画面と、圏外用の画面(/saved)の両方から使う。

function Screen({ back, title, children }: { back: ReactNode; title?: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 p-6 pt-2">
      <Suspense fallback={<div className="min-h-11" />}>{back}</Suspense>
      {title && <h1 className="text-2xl font-bold">{title}</h1>}
      <Suspense fallback={<p role="status">読み込んでいます…</p>}>{children}</Suspense>
    </main>
  );
}

export const EventScreen = () => (
  <Screen back={<EventHomeBackLink />}>
    <EventHome />
  </Screen>
);

export const CircleScreen = () => (
  <Screen back={<EventChildBackLink />}>
    <CirclePage />
  </Screen>
);

export const TodayScreen = () => (
  <Screen back={<EventChildBackLink />} title="当日リスト">
    <TodayListPage />
  </Screen>
);

export const PurchasesScreen = () => (
  <Screen back={<EventChildBackLink />} title="購入リスト">
    <PurchaseListPage />
  </Screen>
);

export const ImpulseScreen = () => (
  <Screen back={<TodayBackLink />} title="突発購入">
    <ImpulsePage />
  </Screen>
);

export const ErrandsScreen = () => (
  <Screen back={<EventChildBackLink />} title="お使い">
    <ErrandsPage />
  </Screen>
);

export const MapScreen = () => (
  <Screen back={<EventChildBackLink />} title="マップ">
    <MapPage />
  </Screen>
);
