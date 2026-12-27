import type { Metadata } from "next";
import { ImpulseScreen } from "@/features/offline/screens";

export const metadata: Metadata = { title: "突発購入" };

export default function ImpulsePage() {
  return <ImpulseScreen />;
}
