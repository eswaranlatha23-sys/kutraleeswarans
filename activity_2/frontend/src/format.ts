export const count = (n: number): string => n.toLocaleString();

export const money = (n: number): string =>
  n.toLocaleString(undefined, { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });

/** A whole number typed by a person, or null when it isn't one. */
export function wholeNumber(text: string): number | null {
  const value = text.trim();
  return /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
}
