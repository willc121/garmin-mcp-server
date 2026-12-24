import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { GarminClient } from "./garmin";
export declare function createServer(garmin: GarminClient, timeLimit?: number): Server;
