import { SpaceText } from "@/features/circles/space-text";
import { formatYen } from "@/features/events/format";
import { Thumbnail } from "@/features/images/thumbnail";
import type { Errand } from "./api";
import { FALLBACK_LABELS } from "./labels";

/** 上限の金額と、売切のときの指示。 */
export function TermsText({ maxPrice, fallback }: Pick<Errand, "maxPrice" | "fallback">) {
  return (
    <p className="text-sm">
      上限 {maxPrice === null ? "なし" : `${formatYen(maxPrice)}(合計)`}・売切なら{FALLBACK_LABELS[fallback]}
    </p>
  );
}

/** 頼まれた先のサークルと、お品書き。依頼者のサークルの画面は開けないことがあるので、要るものをここに出す。 */
export function ErrandPlace({ errand }: { errand: Errand }) {
  const { requester, circleName, eventId } = errand;
  // 取り消されたあとは、依頼者の画像を見られない。
  const menuImageIds = errand.requestStatus === "cancelled" ? [] : errand.menuImageIds;
  return (
    <div className="flex flex-col gap-1 pb-2">
      <p className="text-2xl font-bold break-words">
        <SpaceText {...errand} />
      </p>
      <p className="font-bold break-words">{circleName}</p>
      <p className="text-sm break-words">{requester.name}さんのお使い</p>
      {menuImageIds.length > 0 && (
        <ul aria-label="お品書き" className="flex flex-wrap gap-2">
          {menuImageIds.map((imageId, index) => (
            <li key={imageId}>
              <Thumbnail
                eventId={eventId}
                imageId={imageId}
                alt={`${circleName}のお品書き${menuImageIds.length > 1 ? ` ${index + 1}` : ""}`}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
