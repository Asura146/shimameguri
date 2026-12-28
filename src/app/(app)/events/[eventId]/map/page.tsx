import type { Metadata } from "next";
import { MapScreen } from "@/features/offline/screens";

export const metadata: Metadata = { title: "マップ" };

export default function VenueMapPage() {
  return <MapScreen />;
}
