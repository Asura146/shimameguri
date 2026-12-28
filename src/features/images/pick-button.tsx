import { type ChangeEvent, type ReactNode, useId } from "react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { IMAGE_TYPES } from "@/server/image-rules";

/** 画像などのファイルを選ぶボタン。画像なら、スマホではその場で撮ることもできる。 */
export function PickButton({
  children,
  // HEIC を入れないと、iPhone は JPEG に直して渡してくれる。
  accept = IMAGE_TYPES.join(","),
  multiple,
  disabled,
  onPick,
  className,
}: {
  children: ReactNode;
  accept?: string;
  multiple?: boolean;
  disabled?: boolean;
  onPick: (files: File[]) => void;
  className?: string;
}) {
  const id = useId();
  const pick = (change: ChangeEvent<HTMLInputElement>) => {
    const files = [...(change.target.files ?? [])];
    // 同じ画像を選び直しても、もう一度呼ばれるようにする。
    change.target.value = "";
    if (files.length > 0) onPick(files);
  };
  return (
    <>
      <input
        id={id}
        type="file"
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        onChange={pick}
        className="peer sr-only"
      />
      <label
        htmlFor={id}
        className={cn(
          buttonVariants({ variant: "outline" }),
          "cursor-pointer peer-focus-visible:border-ring peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50 peer-disabled:pointer-events-none peer-disabled:opacity-50",
          className,
        )}
      >
        {children}
      </label>
    </>
  );
}
