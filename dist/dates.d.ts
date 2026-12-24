export interface Span {
    from: string;
    to: string;
}
export declare function isDay(value: unknown): value is string;
export declare const addDays: (day: string, days: number) => string;
export declare const countDays: ({ from, to }: Span) => number;
/** The date on this computer's clock. Using UTC here would jump to tomorrow every evening in the US. */
export declare function localDay(ms: number): string;
/** The whole calendar months, half-years or years that cover a span. */
export declare function calendarBlocks({ from, to }: Span, months: 1 | 6 | 12): Span[];
