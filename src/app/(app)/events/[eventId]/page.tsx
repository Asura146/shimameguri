import type { Metadata } from "next";
import { EventScreen } from "@/features/offline/screens";

export const metadata: Metadata = { title: "イベント" };

export default function EventPage() {
  return <EventScreen />;
}
