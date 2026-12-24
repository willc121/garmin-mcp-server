"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createServer = createServer;
const index_js_1 = require("@modelcontextprotocol/sdk/server/index.js");
const stdio_js_1 = require("@modelcontextprotocol/sdk/server/stdio.js");
const types_js_1 = require("@modelcontextprotocol/sdk/types.js");
const garmin_1 = require("./garmin");
const tools_1 = require("./tools");
const tools_catalog_1 = require("./tools.catalog");
// MCP clients tend to give up on a tool after 60 seconds.
const TIME_LIMIT = 45000;
function createServer(garmin, timeLimit = TIME_LIMIT) {
    const server = new index_js_1.Server({ name: "garmin-health-mcp-server", version: "2.0.0" }, {
        capabilities: { tools: {} },
        instructions: "Live, read-only health and workout data from the user's own Garmin account. " +
            "Questions about overtraining, fatigue or recovery need get_training_load, get_hrv and get_sleep together.",
    });
    server.setRequestHandler(types_js_1.ListToolsRequestSchema, async () => {
        // Single source of truth: tools.catalog.ts
        return {
            tools: tools_catalog_1.TOOL_CATALOG.map((tool) => ({ ...tool, annotations: { readOnlyHint: true } })),
        };
    });
    server.setRequestHandler(types_js_1.CallToolRequestSchema, async (request) => {
        const { name, arguments: args = {} } = request.params;
        const started = Date.now();
        // stdout is the connection to Claude, so logs go to stderr. They never include health data.
        const log = (outcome) => console.error(`[${name}] ${outcome} in ${Date.now() - started} ms`);
        try {
            // Checking the list keeps out names every object has, such as "constructor".
            if (!tools_catalog_1.TOOL_CATALOG.some((tool) => tool.name === name)) {
                throw new garmin_1.PlainEnglishError(`There's no tool called ${name}.`);
            }
            const answer = await inTime(tools_1.TOOLS[name](garmin, args), timeLimit);
            log("answered");
            return { content: [{ type: "text", text: toText(answer) }] };
        }
        catch (error) {
            if (error instanceof garmin_1.PlainEnglishError) {
                log("couldn't answer");
                return { content: [{ type: "text", text: error.message }], isError: true };
            }
            // An unexpected error can quote the data it failed on, so only say what kind and where.
            const { name: kind, stack = "" } = error;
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
function inTime(work, limit) {
    let timer;
    const late = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new garmin_1.PlainEnglishError("This isn't finished yet, usually because Garmin only answers 100 requests a minute. Nothing is lost: make the same request again now and it carries on from here.")), limit);
    });
    return Promise.race([work, late]).finally(() => clearTimeout(timer));
}
/** JSON with one fact or workout per line: easy to read, and about half the size of indented JSON. */
function toText(answer) {
    const lines = Object.entries(answer).map(([key, value]) => {
        const rows = Array.isArray(value) && value.map((row) => `    ${JSON.stringify(row)}`);
        return `  "${key}": ${rows ? `[\n${rows.join(",\n")}\n  ]` : JSON.stringify(value)}`;
    });
    return `{\n${lines.join(",\n")}\n}`;
}
async function main() {
    await createServer(new garmin_1.GarminClient()).connect(new stdio_js_1.StdioServerTransport());
    console.error("Garmin Health MCP Server running on stdio");
}
if (require.main === module)
    main().catch(console.error);
