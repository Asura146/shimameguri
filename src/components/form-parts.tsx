"use client";

import Link from "next/link";
import { type ComponentProps, type ReactNode, useId } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

type Labels = { label: string; hint?: string };
type InputIds = { id: string; "aria-describedby"?: string };

/** 入力欄に見出しと補足を付ける。 */
function Labeled({ label, hint, children }: Labels & { children: (ids: InputIds) => ReactNode }) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <Field className="min-w-0">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {children({ id, "aria-describedby": hint ? hintId : undefined })}
      {hint && <FieldDescription id={hintId}>{hint}</FieldDescription>}
    </Field>
  );
}

/** 見出し付きの1行の入力欄。 */
export function TextField({ label, hint, ...input }: Labels & ComponentProps<"input">) {
  return (
    <Labeled label={label} hint={hint}>
      {(ids) => <Input {...input} {...ids} />}
    </Labeled>
  );
}

/** 見出し付きの複数行の入力欄。 */
export function TextareaField({ label, hint, ...textarea }: Labels & ComponentProps<"textarea">) {
  return (
    <Labeled label={label} hint={hint}>
      {(ids) => <Textarea {...textarea} {...ids} />}
    </Labeled>
  );
}

/** 見出し付きの選択欄。スマホでは、端末の選択画面が開く。 */
export function SelectField({ label, hint, ...select }: Labels & ComponentProps<typeof NativeSelect>) {
  return (
    <Labeled label={label} hint={hint}>
      {(ids) => <NativeSelect {...select} {...ids} />}
    </Labeled>
  );
}

export function SubmitButton(props: Omit<ComponentProps<typeof Button>, "type">) {
  return <Button {...props} type="submit" />;
}

/** 前の送信が届いていて、もう登録済みだったときの知らせ。 */
export function AlreadyCreated({ href, linkText, children }: { href: string; linkText: string; children: ReactNode }) {
  return (
    <Alert className="border-destructive">
      <AlertDescription className="text-foreground">{children}</AlertDescription>
      <Link href={href} replace className={cn(buttonVariants({ variant: "link", size: "inline" }), "justify-self-start")}>
        {linkText}
      </Link>
    </Alert>
  );
}
