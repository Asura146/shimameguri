/** 全角・半角、大文字・小文字、空白の違いをそろえる。同じサークルや頒布物かを、名前で比べるために使う。 */
export const normalizeName = (name: string) => name.normalize("NFKC").toLowerCase().replace(/\s/g, "");
