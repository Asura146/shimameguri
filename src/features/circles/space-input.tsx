"use client";

import { SelectField, TextField } from "@/components/form-parts";
import { FieldLegend, FieldSet } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { NativeSelectOption } from "@/components/ui/native-select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { EventDetail } from "@/features/events/api";
import { parseSpace } from "@/lib/parser/space";
import { SPACE_MAX } from "@/server/circle-rules";
import { saveSpaceMode, type SpaceMode } from "./space-mode";
import { pickFrom, type SpacePick, textFrom } from "./space-pick";

type Template = EventDetail["template"];

/** 書式とホールの選択肢があるテンプレート(コミケ)だけ、項目ごとに入れられる。 */
export const canPick = ({ spacePattern, hallLabels }: Template) => spacePattern !== null && hallLabels.length > 0;

const MODES: [SpaceMode, string][] = [
  ["text", "まとめて入力"],
  ["pick", "分けて入力"],
];

export function SpaceModeSwitch({ mode }: { mode: SpaceMode }) {
  return (
    <ToggleGroup
      aria-label="スペース番号の入れ方"
      variant="outline"
      value={[mode]}
      onValueChange={([value]) => {
        // 選んであるほうをもう一度押すと空になる。そのときは変えない。
        if (value) saveSpaceMode(value as SpaceMode);
      }}
      className="w-full"
    >
      {MODES.map(([value, label]) => (
        <ToggleGroupItem key={value} value={value} className="flex-1">
          {label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/** 番号の入力中の値。pick は、項目ごとに入れたものがあるときだけ入る。 */
export type SpaceValue = { spaceRaw: string; pick: SpacePick | null };

/** 項目ごとに入れたものが、足りないか読み取れないか。 */
export const isHalfPicked = ({ spaceRaw, pick }: SpaceValue, template: Template) =>
  pick !== null && spaceRaw !== "" && !parseSpace(spaceRaw, template.spacePattern);

export function SpaceInput({
  template,
  mode,
  value,
  onChange,
}: {
  template: Template;
  mode: SpaceMode;
  value: SpaceValue;
  onChange: (value: SpaceValue) => void;
}) {
  const { spaceRaw } = value;
  if (mode === "text") {
    return (
      <TextField
        label="スペース番号"
        value={spaceRaw}
        onChange={(change) => onChange({ spaceRaw: change.target.value, pick: null })}
        maxLength={SPACE_MAX}
        placeholder={template.spacePattern ? "例: 東ア-01a" : undefined}
        hint={spaceHint(spaceRaw, template.spacePattern)}
      />
    );
  }

  const pick = value.pick ?? pickFrom(spaceRaw, template.spacePattern);
  const change = (part: Partial<SpacePick>) => {
    const next = { ...pick, ...part };
    onChange({ spaceRaw: textFrom(next), pick: next });
  };
  const unreadable = value.pick === null && spaceRaw.trim() !== "" && !parseSpace(spaceRaw, template.spacePattern);
  return (
    <FieldSet className="gap-3">
      <FieldLegend>スペース番号</FieldLegend>
      {unreadable && <p className="text-sm">いまの番号「{spaceRaw}」は、項目に分けられません。下に入れると置き換わります</p>}
      <div className="grid grid-cols-2 gap-3">
        <Select
          label="ホール"
          empty="未選択"
          values={template.hallLabels}
          value={pick.area}
          onChange={(area) => change({ area })}
        />
        <Select
          label="ホール番号"
          empty="指定なし"
          values={HALL_NUMBERS}
          value={pick.hallNumber}
          onChange={(hallNumber) => change({ hallNumber })}
        />
        <TextField
          label="ブロック"
          value={pick.block}
          onChange={(input) => change({ block: input.target.value })}
          maxLength={PART_MAX}
          placeholder="例: ア"
          autoCapitalize="none"
          autoCorrect="off"
        />
        <TextField
          label="番号"
          value={pick.number}
          onChange={(input) => change({ number: input.target.value })}
          maxLength={PART_MAX}
          placeholder="例: 01"
          inputMode="numeric"
        />
      </div>
      {template.hasAbSide && (
        <RadioGroup
          aria-label="a / b"
          value={pick.side}
          onValueChange={(side) => change({ side })}
          className="grid-cols-3 gap-3"
        >
          {SIDES.map((side) => (
            <Label
              key={side}
              className="min-h-12 justify-center rounded-lg border border-input bg-card has-data-checked:border-primary"
            >
              <RadioGroupItem value={side} />
              {side}
            </Label>
          ))}
        </RadioGroup>
      )}
    </FieldSet>
  );
}

const HALL_NUMBERS = Array.from({ length: 8 }, (_, i) => String(i + 1));
const SIDES = ["a", "b", "ab"];
/** 日本語の変換中の文字も入るよう、余裕を持たせる。 */
const PART_MAX = 10;

function Select({
  label,
  empty,
  values,
  value,
  onChange,
}: {
  label: string;
  empty: string;
  values: string[];
  value: string;
  onChange: (value: string) => void;
}) {
  // まとめて入力した「東456」のように、選択肢に無いものも選んだ状態で出す。
  const options = value === "" || values.includes(value) ? values : [...values, value];
  return (
    <SelectField label={label} value={value} onChange={(change) => onChange(change.target.value)}>
      <NativeSelectOption value="">{empty}</NativeSelectOption>
      {options.map((option) => (
        <NativeSelectOption key={option}>{option}</NativeSelectOption>
      ))}
    </SelectField>
  );
}

/** 番号をどう読んだかを、保存する前に見せる。 */
function spaceHint(spaceRaw: string, pattern: string | null): string | undefined {
  if (!pattern || !spaceRaw.trim()) return undefined;
  const space = parseSpace(spaceRaw, pattern);
  if (!space) return "「東ア-01a」の形で読み取れません。このままでも保存できますが、一覧では後ろに並びます";
  const { hall, block, number, side } = space;
  return `ホール ${hall} / ブロック ${block} / 番号 ${String(number).padStart(2, "0")} / ${side}`;
}
