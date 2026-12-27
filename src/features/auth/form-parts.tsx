import type { ComponentProps } from "react";

/** ログインと新規登録で使う、見出し付きの入力欄。 */
export function Field({ label, hint, ...input }: { label: string; hint?: string } & ComponentProps<"input">) {
  return (
    <label className="flex flex-col gap-1 font-bold">
      {label}
      <input {...input} className="min-h-12 rounded-xl border border-foreground/40 bg-white px-4 text-base" />
      {hint && <span className="text-sm font-normal">{hint}</span>}
    </label>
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
