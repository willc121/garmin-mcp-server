"use strict";
// A small read-only client for Garmin's Personal API. It only ever talks to Garmin.
// Reference: https://developer.garmin.com/gc-developer-program/personal/swagger-docs/
var __classPrivateFieldGet = (this && this.__classPrivateFieldGet) || function (receiver, state, kind, f) {
    if (kind === "a" && !f) throw new TypeError("Private accessor was defined without a getter");
    if (typeof state === "function" ? receiver !== state || !f : !state.has(receiver)) throw new TypeError("Cannot read private member from an object whose class did not declare it");
    return kind === "m" ? f : kind === "a" ? f.call(receiver) : f ? f.value : state.get(receiver);
};
var __classPrivateFieldSet = (this && this.__classPrivateFieldSet) || function (receiver, state, value, kind, f) {
    if (kind === "m") throw new TypeError("Private method is not writable");
    if (kind === "a" && !f) throw new TypeError("Private accessor was defined without a setter");
    if (typeof state === "function" ? receiver !== state || !f : !state.has(receiver)) throw new TypeError("Cannot write private member to an object whose class did not declare it");
    return (kind === "a" ? f.call(receiver, value) : f ? f.value = value : state.set(receiver, value)), value;
};
var _GarminClient_token;
Object.defineProperty(exports, "__esModule", { value: true });
exports.GarminClient = exports.PlainEnglishError = void 0;
exports.readApiKey = readApiKey;
const node_fs_1 = require("node:fs");
const node_os_1 = require("node:os");
const node_path_1 = require("node:path");
const promises_1 = require("node:timers/promises");
const dates_1 = require("./dates");
const GARMIN = "https://personal.connectapi.garmin.com";
const TOKEN_PATH = "/personalapitoken-service/personal-api/personal-api-key/token";
const ACTIVITIES_PATH = "/activitylist-service/activities/search/activities";
const KEY_PAGE = "https://connect.garmin.com/app/settings/personalApiToken";
const KEY_VARIABLE = "GARMIN_PERSONAL_API_KEY";
const KEY_FILE = ".config/garmin/connect-personal-api-key";
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const PAGE_SIZE = 100; // The most Garmin allows.
const MAX_PARALLEL = 5;
const REQUEST_TIMEOUT = 15 * SECOND;
/** An error written for the reader. Its message never holds the key, a token or health data. */
class PlainEnglishError extends Error {
}
exports.PlainEnglishError = PlainEnglishError;
class GarminClient {
    constructor(options = {}) {
        // Private at run time too, so text made from this object can't include it.
        _GarminClient_token.set(this, void 0);
        this.pausedUntil = 0;
        this.active = 0;
        this.queue = [];
        this.saved = new Map();
        this.readKey = options.readKey ?? readApiKey;
        this.fetch = options.fetch ?? fetch;
        this.now = options.now ?? Date.now;
        this.wait = options.wait ?? promises_1.setTimeout;
    }
    today() {
        return (0, dates_1.localDay)(this.now());
    }
    /** Newest first. */
    async workouts(span) {
        const workouts = await this.inBlocks("workouts", span, 6, async ({ from, to }) => {
            const found = new Map();
            for (let start = 0;; start += PAGE_SIZE) {
                const page = asList(await this.get(`${ACTIVITIES_PATH}?start=${start}&limit=${PAGE_SIZE}&startDate=${from}&endDate=${to}`));
                // A workout that syncs between two pages shifts the rest along, so one can appear twice.
                for (const raw of page)
                    found.set(raw.activityId, toWorkout(raw));
                if (page.length < PAGE_SIZE)
                    return [...found.values()];
            }
        });
        return workouts.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    }
    firstWorkoutDay() {
        return this.remember("first workout", this.today(), async () => {
            const [first] = asList(await this.get(`${ACTIVITIES_PATH}?start=0&limit=1&sortOrder=asc`));
            return first ? toWorkout(first).date : null;
        });
    }
    nights(span) {
        // Garmin allows 31 days at a time.
        return this.inBlocks("sleep", span, 1, async ({ from, to }) => asList(await this.get(`/sleep-service/sleep/dailySleepSummariesByDate?startDate=${from}&endDate=${to}`))
            // Garmin includes a placeholder for a night that has no sleep recorded, and no date either.
            .filter((raw) => raw.calendarDate && measured(raw.sleepTimeSeconds))
            .map((raw) => ({
            date: raw.calendarDate,
            hours: raw.sleepTimeSeconds / 3600,
            score: measured(raw.sleepScores?.overall?.value),
        })));
    }
    hrv(span) {
        return this.inBlocks("hrv", span, 12, async ({ from, to }) => asList((await this.get(`/hrv-service/hrv/daily/${from}/${to}`))?.hrvSummaries).map((raw) => {
            const low = measured(raw.baseline?.balancedLow);
            const high = measured(raw.baseline?.balancedUpper);
            return {
                date: raw.calendarDate,
                lastNight: measured(raw.lastNightAvg),
                sevenDayAverage: measured(raw.weeklyAvg),
                baseline: low && high ? { low, high } : null,
                status: /^(BALANCED|UNBALANCED|LOW|POOR)$/.test(raw.status)
                    ? raw.status.toLowerCase()
                    : null,
            };
        }));
    }
    vo2max(span) {
        return this.inBlocks("vo2max", span, 12, async ({ from, to }) => asList(await this.get(`/metrics-service/metrics/maxmet/daily/${from}/${to}`)).flatMap((raw) => [
            ...toVo2Max("running", raw.generic), // Garmin's "generic" is the running estimate.
            ...toVo2Max("cycling", raw.cycling),
        ]));
    }
    /** Only zones that are really set up. Garmin can also fill in default ones, which would look real. */
    heartRateZones() {
        return this.remember("zones", this.today(), async () => asList(await this.get("/biometric-service/heartRateZones/v2?generateDefaults=false"))
            .filter((raw) => measured(raw.zone1Floor))
            .map((raw) => ({
            sport: raw.sport === "DEFAULT" ? "all sports" : raw.sport.toLowerCase(),
            method: raw.trainingMethod?.toLowerCase().replace(/_/g, " ") ?? null,
            floors: [1, 2, 3, 4, 5].map((zone) => raw[`zone${zone}Floor`]),
            max: measured(raw.maxHeartRateUsed),
            resting: measured(raw.restingHeartRateUsed),
            lactateThreshold: measured(raw.lactateThresholdHeartRateUsed),
        })));
    }
    /** Oldest first. Fetches whole calendar blocks, so different questions about the same days share them. */
    async inBlocks(what, span, months, load) {
        const blocks = await Promise.all((0, dates_1.calendarBlocks)(span, months).map((block) => this.remember(`${what} ${block.from}`, block.to, () => load(block))));
        return blocks
            .flat()
            .filter(({ date }) => date >= span.from && date <= span.to)
            .sort((a, b) => a.date.localeCompare(b.date));
    }
    remember(name, lastDay, load) {
        const saved = this.saved.get(name);
        if (saved && saved.expires > this.now())
            return saved.value;
        // A watch can take days to sync, so anything recent is checked again soon.
        const settled = lastDay < (0, dates_1.addDays)(this.today(), -7);
        const value = load();
        this.saved.set(name, {
            value,
            expires: this.now() + (settled ? 12 * HOUR : 5 * MINUTE),
        });
        value.catch(() => this.saved.delete(name));
        return value;
    }
    async get(path) {
        const ask = (token) => this.send("GET", path, { Authorization: `Bearer ${token}`, Accept: "application/json" });
        const token = await this.signIn();
        let reply = await ask(token);
        if (reply.status === 401)
            reply = await ask(await this.signIn(token));
        if (reply.status === 401 || reply.status === 403) {
            throw new PlainEnglishError(`Garmin accepted the API key but wouldn't share this data. Check the key at ${KEY_PAGE}, or create a new one.`);
        }
        if (reply.status >= 400) {
            throw new PlainEnglishError(`Garmin couldn't answer this (HTTP ${reply.status}). It's usually a problem on their side, so try again in a few minutes.`);
        }
        if (!reply.body)
            return null; // HTTP 204: nothing recorded.
        try {
            return JSON.parse(reply.body);
        }
        catch {
            throw new PlainEnglishError("Garmin sent back something unreadable. Try again in a few minutes.");
        }
    }
    /** Tokens last 24 hours and can't be refreshed, so the key is traded for a new one when needed. */
    async signIn(rejected) {
        const token = __classPrivateFieldGet(this, _GarminClient_token, "f");
        if (token && token.value !== rejected && token.expires - this.now() > 5 * MINUTE) {
            return token.value;
        }
        this.signingIn ?? (this.signingIn = this.tradeKeyForToken().finally(() => (this.signingIn = undefined)));
        return this.signingIn;
    }
    async tradeKeyForToken() {
        const reply = await this.send("POST", TOKEN_PATH, {
            Authorization: `ApiKey ${this.readKey()}`,
            Accept: "*/*",
        });
        if ([400, 401, 403].includes(reply.status)) {
            throw new PlainEnglishError(`Garmin didn't accept the API key. It may have expired (keys last 30 days to a year), been deleted, or been pasted wrong. Create a new one at ${KEY_PAGE} and save it in place of the old one.`);
        }
        const value = reply.body.trim();
        const expires = tokenExpiry(value);
        if (reply.status !== 200 || !expires) {
            throw new PlainEnglishError(`Garmin's sign-in isn't working right now (HTTP ${reply.status}). Try again in a few minutes.`);
        }
        __classPrivateFieldSet(this, _GarminClient_token, { value, expires }, "f");
        return value;
    }
    async send(method, path, headers) {
        const done = await this.takeTurn();
        try {
            let refused = 0;
            let retried = false;
            while (true) {
                // Garmin allows 100 requests a minute. Over that, every request waits, not only the one it told.
                const rest = this.pausedUntil - this.now();
                if (rest > 2 * MINUTE) {
                    throw new PlainEnglishError(`Garmin isn't taking more requests right now. Try again in about ${Math.ceil(rest / MINUTE)} minutes.`);
                }
                if (rest > 0)
                    await this.wait(rest);
                let status;
                let body;
                let retryAfter;
                try {
                    const response = await this.fetch(GARMIN + path, {
                        method,
                        headers,
                        redirect: "error", // Never carry the key or token to another address.
                        signal: AbortSignal.timeout(REQUEST_TIMEOUT),
                    });
                    status = response.status;
                    retryAfter = response.headers.get("retry-after");
                    body = await response.text();
                }
                catch {
                    // The original error can quote the request headers, so it isn't passed on.
                    if (retried) {
                        throw new PlainEnglishError("I couldn't reach Garmin. Check the internet connection and try again.");
                    }
                    retried = true;
                    await this.wait(SECOND);
                    continue;
                }
                if (status === 429) {
                    // Refused again after waiting as told, so stop asking for a while.
                    const seconds = ++refused > 3 ? 300 : secondsToRest(body, retryAfter);
                    this.pausedUntil = this.now() + seconds * SECOND;
                    continue;
                }
                if (status >= 500 && !retried) {
                    retried = true;
                    await this.wait(SECOND);
                    continue;
                }
                return { status, body };
            }
        }
        finally {
            done();
        }
    }
    async takeTurn() {
        if (this.active < MAX_PARALLEL)
            this.active++;
        else
            await new Promise((resolve) => this.queue.push(resolve));
        return () => {
            const next = this.queue.shift();
            if (next)
                next();
            else
                this.active--;
        };
    }
}
exports.GarminClient = GarminClient;
_GarminClient_token = new WeakMap();
/** Looks where Garmin's own client does: the environment variable, then the key file. */
function readApiKey() {
    let source = KEY_VARIABLE;
    let key = process.env[KEY_VARIABLE];
    if (key === undefined) {
        source = `~/${KEY_FILE}`;
        try {
            key = (0, node_fs_1.readFileSync)((0, node_path_1.join)((0, node_os_1.homedir)(), KEY_FILE), "utf8");
        }
        catch (error) {
            const code = error.code;
            throw new PlainEnglishError(code === "ENOENT"
                ? `There's no Garmin API key yet. Create one at ${KEY_PAGE} and save it in ${source}, or set ${KEY_VARIABLE}.`
                : `I found ${source} but couldn't open it (${code}). Check the file's permissions.`);
        }
    }
    key = key.trim();
    if (!key) {
        throw new PlainEnglishError(`${source} is empty. Paste in a Garmin API key from ${KEY_PAGE}.`);
    }
    // Node quotes an invalid header in its error message, so a mangled key has to be caught here.
    if (!/^[\x21-\x7e]+$/.test(key)) {
        throw new PlainEnglishError(`${source} doesn't look like a Garmin API key. It should hold only the key, on one line.`);
    }
    return key;
}
/** When a token expires, or null if the text isn't a token at all. */
function tokenExpiry(token) {
    if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token))
        return null;
    try {
        const { exp } = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
        return typeof exp === "number" ? exp * SECOND : null;
    }
    catch {
        return null;
    }
}
function secondsToRest(body, retryAfter) {
    let seconds = Number(retryAfter);
    try {
        seconds = Number(JSON.parse(body).retryInSeconds) || seconds;
    }
    catch {
        // The header is enough.
    }
    // Garmin rounds down, and asking a moment too soon gets refused again.
    return seconds > 0 ? Math.ceil(seconds) + 1 : 30;
}
function asList(value) {
    if (value === null || value === undefined)
        return [];
    if (Array.isArray(value))
        return value;
    throw new PlainEnglishError("Garmin's answer wasn't in the form I expected. Their API may have changed.");
}
/** Garmin writes 0 for things it didn't measure, and none of these can really be 0. */
function measured(value) {
    return typeof value === "number" && value > 0 ? value : null;
}
function toVo2Max(sport, raw) {
    const value = measured(raw?.vo2MaxPreciseValue) ?? measured(raw?.vo2MaxValue);
    return value ? [{ date: raw.calendarDate, sport, value }] : [];
}
/** Keeps only what the tools use. Garmin also sends GPS positions, titles and place names. */
function toWorkout(raw) {
    const type = raw.activityType.typeKey.replace(/_(v2|ws)$/, "");
    return {
        startedAt: raw.startTimeLocal,
        date: raw.startTimeLocal.slice(0, 10),
        type,
        group: groupOf(type, raw.activityType),
        meters: measured(raw.distance),
        seconds: measured(raw.duration),
        heartRate: measured(raw.averageHR),
        load: measured(raw.activityTrainingLoad),
    };
}
// Garmin's ids for the parent types people ask about by name. Every kind of ride has parent 2.
const PARENT_TYPES = {
    1: "running",
    2: "cycling",
    3: "hiking",
    9: "walking",
    26: "swimming",
};
// Garmin files these under broader parents: skiing with skating, climbing with yoga.
const SKIING = /^(resort|backcountry|cross_country|skate)_(skiing|snowboarding)/;
const CLIMBING = /^(indoor_climbing|rock_climbing|bouldering)$/;
function groupOf(type, ids) {
    if (SKIING.test(type))
        return "skiing";
    if (CLIMBING.test(type))
        return "climbing";
    return PARENT_TYPES[ids.parentTypeId] ?? PARENT_TYPES[ids.typeId] ?? type;
}
