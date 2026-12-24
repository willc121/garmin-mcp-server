import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

import { GarminClient, PlainEnglishError } from "./garmin";
import { TOOLS } from "./tools";
import { TOOL_CATALOG } from "./tools.catalog";

// MCP clients tend to give up on a tool after 60 seconds.
const TIME_LIMIT = 45_000;

export function createServer(garmin: GarminClient, timeLimit = TIME_LIMIT): Server {
  const server = new Server(
    { name: "garmin-health-mcp-server", version: "2.0.0" },
    {
      capabilities: { tools: {} },
      instructions:
        "Live, read-only health and workout data from the user's own Garmin account. " +
        "Questions about overtraining, fatigue or recovery need get_training_load, get_hrv and get_sleep together.",
    }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    // Single source of truth: tools.catalog.ts
    return {
      tools: TOOL_CATALOG.map((tool) => ({ ...tool, annotations: { readOnlyHint: true } })) as any,
    };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args = {} } = request.params;
    const started = Date.now();
    // stdout is the connection to Claude, so logs go to stderr. They never include health data.
    const log = (outcome: string) =>
      console.error(`[${name}] ${outcome} in ${Date.now() - started} ms`);

    try {
      // Checking the list keeps out names every object has, such as "constructor".
      if (!TOOL_CATALOG.some((tool) => tool.name === name)) {
        throw new PlainEnglishError(`There's no tool called ${name}.`);
      }
      const answer = await inTime(TOOLS[name](garmin, args), timeLimit);
      log("answered");
      return { content: [{ type: "text", text: toText(answer) }] };
    } catch (error) {
      if (error instanceof PlainEnglishError) {
        log("couldn't answer");
        return { content: [{ type: "text", text: error.message }], isError: true };
      }
      // An unexpected error can quote the data it failed on, so only say what kind and where.
      const { name: kind, stack = "" } = error as Error;
      log(`failed with ${kind} ${stack.split("\n").find((line) => /^\s+at /.test(line))?.trim()}`);
      return {
        content: [{ type: "text", text: "Something went wrong inside the Garmin server." }],
        isError: true,
      };
    }
  });

  return server;
}

/** Reading goes on after the limit, so the same question asked again picks up from there. */
function inTime<T>(work: Promise<T>, limit: number): Promise<T> {
  let timer: NodeJS.Timeout;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(
          new PlainEnglishError(
            "This isn't finished yet, usually because Garmin only answers 100 requests a minute. Nothing is lost: make the same request again now and it carries on from here."
          )
        ),
      limit
    );
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** JSON with one fact or workout per line: easy to read, and about half the size of indented JSON. */
function toText(answer: Record<string, unknown>): string {
  const lines = Object.entries(answer).map(([key, value]) => {
    const rows = Array.isArray(value) && value.map((row) => `    ${JSON.stringify(row)}`);
    return `  "${key}": ${rows ? `[\n${rows.join(",\n")}\n  ]` : JSON.stringify(value)}`;
  });
  return `{\n${lines.join(",\n")}\n}`;
}

async function main() {
  await createServer(new GarminClient()).connect(new StdioServerTransport());
  console.error("Garmin Health MCP Server running on stdio");
}

if (require.main === module) main().catch(console.error);
