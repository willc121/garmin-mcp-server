import { Span } from "./dates";
/** An error written for the reader. Its message never holds the key, a token or health data. */
export declare class PlainEnglishError extends Error {
}
export interface Workout {
    startedAt: string;
    date: string;
    type: string;
    group: string;
    meters: number | null;
    seconds: number | null;
    heartRate: number | null;
    load: number | null;
}
export interface Night {
    date: string;
    hours: number;
    score: number | null;
}
export interface HrvNight {
    date: string;
    lastNight: number | null;
    sevenDayAverage: number | null;
    baseline: {
        low: number;
        high: number;
    } | null;
    status: string | null;
}
export interface Vo2MaxReading {
    date: string;
    sport: "running" | "cycling";
    value: number;
}
export interface HeartRateZones {
    sport: string;
    method: string | null;
    floors: number[];
    max: number | null;
    resting: number | null;
    lactateThreshold: number | null;
}
interface Options {
    readKey?: () => string;
    fetch?: typeof fetch;
    now?: () => number;
    wait?: (ms: number) => Promise<unknown>;
}
export declare class GarminClient {
    #private;
    private readonly readKey;
    private readonly fetch;
    private readonly now;
    private readonly wait;
    private signingIn?;
    private pausedUntil;
    private active;
    private readonly queue;
    private readonly saved;
    constructor(options?: Options);
    today(): string;
    /** Newest first. */
    workouts(span: Span): Promise<Workout[]>;
    firstWorkoutDay(): Promise<string | null>;
    nights(span: Span): Promise<Night[]>;
    hrv(span: Span): Promise<HrvNight[]>;
    vo2max(span: Span): Promise<Vo2MaxReading[]>;
    /** Only zones that are really set up. Garmin can also fill in default ones, which would look real. */
    heartRateZones(): Promise<HeartRateZones[]>;
    /** Oldest first. Fetches whole calendar blocks, so different questions about the same days share them. */
    private inBlocks;
    private remember;
    private get;
    /** Tokens last 24 hours and can't be refreshed, so the key is traded for a new one when needed. */
    private signIn;
    private tradeKeyForToken;
    private send;
    private takeTurn;
}
/** Looks where Garmin's own client does: the environment variable, then the key file. */
export declare function readApiKey(): string;
export {};
