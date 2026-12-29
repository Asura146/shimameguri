import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import type { EventDetail } from "@/features/events/api";
import type { Purchase } from "@/features/purchases/api";

export const requestHref = (eventId: string, purchaseId: string) => `/events/${eventId}/purchases/${purchaseId}/errand`;

/** 頼んだお使いが、いまどうなっているか。 */
export function errandText({ requestStatus, assignee, handedOver }: NonNullable<Purchase["errand"]>) {
  if (requestStatus === "accepted") return `${assignee.name}さんに頼んでいます${handedOver ? "・受渡済" : ""}`;
  return requestStatus === "declined" ? `${assignee.name}さんに辞退されました` : `${assignee.name}さんの返事待ち`;
}

/** 自分の購入に付ける、お使いの状況と、頼む画面へのリンク。 */
export function RequestLink({ event, purchase }: { event: EventDetail; purchase: Purchase }) {
  const { errand, item, status } = purchase;
  const canRequest = event.inGroup && status === "planned";
  const isActive = errand !== null && errand.requestStatus !== "declined";
  if (!isActive && !canRequest) return null;
  return (
    <div className="-my-1 flex min-h-11 items-center justify-between gap-4">
      <p className="min-w-0 text-sm break-words">{errand && errandText(errand)}</p>
      <Link
        href={requestHref(event.id, purchase.id)}
        aria-label={`${item.title}の${isActive ? "お使いを確かめる" : "お使いを頼む"}`}
        className={buttonVariants({ variant: "link", size: "inline" })}
      >
        {isActive ? "確かめる" : errand ? "ほかの人に頼む" : "お使いを頼む"}
      </Link>
    </div>
  );
}
