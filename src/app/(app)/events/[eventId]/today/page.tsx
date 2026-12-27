import type { Metadata } from "next";
import { TodayScreen } from "@/features/offline/screens";

export const metadata: Metadata = { title: "当日リスト" };

export default function TodayPage() {
  return <TodayScreen />;
}
