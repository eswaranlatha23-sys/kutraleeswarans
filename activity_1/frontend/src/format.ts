export const count = (n: number): string => n.toLocaleString();

/** A whole number typed by a person, or null when it isn't one. Commas are allowed. */
export function wholeNumber(text: string): number | null {
  const value = text.trim().replace(/,/g, "");
  return /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
}
