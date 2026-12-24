/** Czech plural: 1 zpráva, 2–4 zprávy, 5+ zpráv. */
export const plural = (
  count: number,
  one: string,
  few: string,
  many: string,
) => (count === 1 ? one : count >= 2 && count <= 4 ? few : many);
export const counted = (
  count: number,
  one: string,
  few: string,
  many: string,
) => `${count} ${plural(count, one, few, many)}`;
