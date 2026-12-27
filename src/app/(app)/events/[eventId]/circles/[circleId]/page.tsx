import type { Metadata } from "next";
import { CircleScreen } from "@/features/offline/screens";

export const metadata: Metadata = { title: "サークル" };

export default function CircleDetailPage() {
  return <CircleScreen />;
}
