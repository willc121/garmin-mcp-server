// Days are "YYYY-MM-DD" text throughout, so nothing slides to another day with the time zone.

export interface Span {
  from: string;
  to: string;
}

const DAY = 86_400_000;

const toMs = (day: string) => Date.parse(`${day}T00:00:00Z`);
const toDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function isDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = toMs(value);
  return !Number.isNaN(ms) && toDay(ms) === value;
}

export const addDays = (day: string, days: number) => toDay(toMs(day) + days * DAY);

export const countDays = ({ from, to }: Span) => (toMs(to) - toMs(from)) / DAY + 1;

/** The date on this computer's clock. Using UTC here would jump to tomorrow every evening in the US. */
export function localDay(ms: number): string {
  const date = new Date(ms);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
}

/** The whole calendar months, half-years or years that cover a span. */
export function calendarBlocks({ from, to }: Span, months: 1 | 6 | 12): Span[] {
  const [year, month] = from.split("-").map(Number);
  let index = Math.floor((month - 1) / months) * months;
  const firstOf = (monthIndex: number) => toDay(Date.UTC(year, monthIndex, 1));

  const blocks: Span[] = [];
  for (; firstOf(index) <= to; index += months) {
    blocks.push({ from: firstOf(index), to: addDays(firstOf(index + months), -1) });
  }
  return blocks;
}
