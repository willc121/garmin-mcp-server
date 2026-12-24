import { GarminClient } from "./garmin";
type Args = Record<string, unknown>;
type Answer = Record<string, unknown>;
export declare const TOOLS: Record<string, (garmin: GarminClient, args: Args) => Promise<Answer>>;
export {};
