import type { Metadata } from "next";
import { PurchasesScreen } from "@/features/offline/screens";

export const metadata: Metadata = { title: "購入リスト" };

export default function PurchasesPage() {
  return <PurchasesScreen />;
}
