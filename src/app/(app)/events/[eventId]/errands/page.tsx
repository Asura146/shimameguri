import type { Metadata } from "next";
import { ErrandsScreen } from "@/features/offline/screens";

export const metadata: Metadata = { title: "お使い" };

export default function Errands() {
  return <ErrandsScreen />;
}
