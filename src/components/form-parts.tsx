import type { ComponentProps, ReactNode } from "react";

export const inputClass = "min-h-12 w-full min-w-0 rounded-xl border border-foreground/40 bg-white px-4 text-base font-normal";

/** 入力欄に見出しと補足を付ける。 */
export function Labeled({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1 font-bold">
      {label}
      {children}
      {hint && <span className="text-sm font-normal">{hint}</span>}
    </label>
  );
}

/** 見出し付きの1行の入力欄。 */
export function Field({ label, hint, ...input }: { label: string; hint?: string } & ComponentProps<"input">) {
  return (
    <Labeled label={label} hint={hint}>
      <input {...input} className={inputClass} />
    </Labeled>
  );
}

export function SubmitButton(props: ComponentProps<"button">) {
  return (
    <button
      {...props}
      type="submit"
      className="min-h-12 rounded-xl bg-accent font-bold text-white disabled:opacity-60"
    />
  );
}
