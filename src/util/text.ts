/** The count and the matching word: "1 card", "0 cards", "2 cards". */
export function plural(n: number, one: string, many: string): string {
  return n + ' ' + (n === 1 ? one : many);
}
