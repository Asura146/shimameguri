import { ChevronLeftIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** 画面の上に出す、1つ上の画面へのリンク。 */
export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className={cn(buttonVariants({ variant: "link", size: "inline" }), "self-start")}>
      <ChevronLeftIcon aria-hidden />
      {children}
    </Link>
  );
}
