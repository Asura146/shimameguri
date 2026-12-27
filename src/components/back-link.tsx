import Link from "next/link";
import type { ReactNode } from "react";

/** 画面の上に出す、1つ上の画面へのリンク。 */
export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="flex min-h-11 items-center gap-1 self-start font-bold text-accent">
      <span aria-hidden>‹</span>
      {children}
    </Link>
  );
}
