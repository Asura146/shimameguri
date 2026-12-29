import type { CANDIDATE_REASONS, ERRAND_FALLBACKS } from "@/server/errand-rules";

export const FALLBACK_LABELS: Record<(typeof ERRAND_FALLBACKS)[number], string> = {
  contact: "連絡する",
  give_up: "諦める",
  substitute: "代わりのものを買う",
};

export const REASON_LABELS: Record<(typeof CANDIDATE_REASONS)[number], string> = {
  circle: "このサークルに行く予定",
  block: "同じブロックに行く予定",
  day: "この日に参加",
};
