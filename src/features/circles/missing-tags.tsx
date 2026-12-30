/** まだ登録していないものを知らせるタグ。リンクの中にも置けるよう、span で作る。 */
export function MissingTags({ names }: { names: string[] }) {
  if (names.length === 0) return null;
  return (
    <span className="my-1 flex flex-wrap gap-2">
      {names.map((name) => (
        <span key={name} className="rounded-full border border-primary bg-primary/10 px-2.5 py-0.5 text-xs font-bold">
          {name}未登録
        </span>
      ))}
    </span>
  );
}
