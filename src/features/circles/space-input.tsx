"use client";

import { useId } from "react";
import { Field, inputClass, Labeled } from "@/components/form-parts";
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
    <div role="group" aria-label="スペース番号の入れ方" className="flex gap-2">
      {MODES.map(([value, label]) => (
        <button
          key={value}
          type="button"
          aria-pressed={mode === value}
          onClick={() => saveSpaceMode(value)}
          className={`min-h-11 flex-1 rounded-xl font-bold ${
            mode === value ? "bg-accent text-white" : "border border-foreground/40 bg-white"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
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
  const radioName = useId();
  const { spaceRaw } = value;
  if (mode === "text") {
    return (
      <Field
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
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 font-bold">スペース番号</legend>
      {unreadable && (
        <p className="text-sm">いまの番号「{spaceRaw}」は、項目に分けられません。下に入れると置き換わります</p>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Select label="ホール" empty="未選択" values={template.hallLabels} value={pick.area} onChange={(area) => change({ area })} />
        <Select
          label="ホール番号"
          empty="指定なし"
          values={HALL_NUMBERS}
          value={pick.hallNumber}
          onChange={(hallNumber) => change({ hallNumber })}
        />
        <Field
          label="ブロック"
          value={pick.block}
          onChange={(input) => change({ block: input.target.value })}
          maxLength={PART_MAX}
          placeholder="例: ア"
          autoCapitalize="none"
          autoCorrect="off"
        />
        <Field
          label="番号"
          value={pick.number}
          onChange={(input) => change({ number: input.target.value })}
          maxLength={PART_MAX}
          placeholder="例: 01"
          inputMode="numeric"
        />
      </div>
      {template.hasAbSide && (
        <div role="radiogroup" aria-label="a / b" className="flex gap-3">
          {SIDES.map((side) => (
            <label
              key={side}
              className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-foreground/40 font-bold has-checked:border-accent"
            >
              <input
                type="radio"
                name={radioName}
                checked={pick.side === side}
                onChange={() => change({ side })}
                className="size-5 accent-accent"
              />
              {side}
            </label>
          ))}
        </div>
      )}
    </fieldset>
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
    <Labeled label={label}>
      <select value={value} onChange={(change) => onChange(change.target.value)} className={inputClass}>
        <option value="">{empty}</option>
        {options.map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
    </Labeled>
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
