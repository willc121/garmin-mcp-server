"use strict";
// What each tool answers: the numbers and what they mean. The judgment is left to Claude.
Object.defineProperty(exports, "__esModule", { value: true });
exports.TOOLS = void 0;
const dates_1 = require("./dates");
const garmin_1 = require("./garmin");
const TWELVE_WEEKS = 84;
const YEAR = 365;
const LONG_AGO = "2000-01-01";
const FIRST_SLEEP_TRACKERS = "2014-01-01";
const FEW = 15; // Up to this many workouts are listed one by one. It covers a busy week.
const MILE = 1609.344;
exports.TOOLS = {
    get_health_summary: getHealthSummary,
    get_activities: getActivities,
    get_training_load: getTrainingLoad,
    get_hrv: getHrv,
    get_sleep: getSleep,
    get_vo2max: getVo2Max,
    get_heart_rate_zones: getHeartRateZones,
};
// ============================================================================
// TOOLS
// ============================================================================
async function getActivities(garmin, args) {
    if (!args.start_date && !(await garmin.firstWorkoutDay())) {
        return { no_data: "There are no workouts in this Garmin account yet." };
    }
    const range = await readRange(garmin, args);
    const all = await garmin.workouts(range);
    if (!all.length)
        return nothing("workouts", range);
    const workouts = all.filter(isType(args.activity_type));
    if (!workouts.length) {
        return {
            no_data: `No workouts from ${range.from} to ${range.to} are called "${args.activity_type}" in Garmin.`,
            types_in_this_range: countBy(all, (w) => w.type),
        };
    }
    const totals = (list) => ({
        workouts: list.length,
        distance_km: total(list.map((w) => w.meters && w.meters / 1000), 1),
        hours: total(list.map((w) => w.seconds && w.seconds / 3600), 1),
    });
    const groups = groupBy(workouts, (w) => w.group);
    const oneSport = groups.length === 1;
    const manyYears = (0, dates_1.countDays)(range) > 366;
    return {
        range,
        totals: {
            ...totals(workouts),
            first: workouts[workouts.length - 1].date,
            latest: workouts[0].date,
        },
        by_type: groups.map(([type, list]) => ({
            type,
            ...totals(list),
            ...(list.some((w) => w.type !== type) && { includes: countBy(list, (w) => w.type) }),
        })),
        ...(manyYears && {
            by_year: trend(range, workouts, (list) => ({
                ...totals(list),
                types: Object.fromEntries(groupBy(list, (w) => (oneSport ? w.type : w.group)).map(([type, some]) => [
                    type,
                    totals(some),
                ])),
            }), "year"),
        }),
        ...(workouts.length <= FEW
            ? { workouts: workouts.map(describeWorkout) }
            : { longest: longest(workouts, manyYears).map(describeWorkout) }),
    };
}
/** The longest of each type. For one sport, the five longest and the longest of each year. */
function longest(workouts, manyYears) {
    const sorted = [...workouts].sort((a, b) => (b.meters ?? 0) - (a.meters ?? 0) || (b.seconds ?? 0) - (a.seconds ?? 0));
    const longestOfEach = (nameOf) => groupBy(sorted, nameOf).map(([, list]) => list[0]);
    const types = longestOfEach((w) => w.group);
    if (types.length > 1)
        return types;
    // An old ultra shouldn't hide this year's marathon.
    const yearly = manyYears ? longestOfEach((w) => w.date.slice(0, 4)) : [];
    return sorted.filter((w, i) => i < 5 || yearly.includes(w));
}
async function getTrainingLoad(garmin, args) {
    const asked = Math.round(Number(args.weeks)) || TWELVE_WEEKS / 7;
    const weeks = Math.min(Math.max(asked, 4), 52);
    const { to } = await readRange(garmin, { end_date: args.end_date }, 7);
    const range = { from: (0, dates_1.addDays)(to, 1 - weeks * 7), to };
    const [workouts, firstEver] = await Promise.all([
        garmin.workouts(range),
        garmin.firstWorkoutDay(),
    ]);
    if (!workouts.length)
        return nothing("workouts", range);
    if (!workouts.some((w) => w.load)) {
        return {
            ...nothing("training load", range),
            workouts: workouts.length,
            why: "Garmin has the workouts but no load for them. That's normal for older watches, and for workouts without heart rate.",
        };
    }
    const describe = (list) => ({
        load: total(list.map((w) => w.load)),
        workouts: list.length,
        without_load: list.filter((w) => !w.load).length,
    });
    const lastSeven = describe(workouts.filter((w) => w.date > (0, dates_1.addDays)(to, -7)));
    const weekly = trend(range, workouts, describe, "week_ending");
    // A week off counts as zero. A week is unknown, and left out, if none of its workouts
    // have a load or if it was over before the first workout ever.
    const lastFour = weekly.slice(-4);
    const known = lastFour.filter((week) => week.workouts ? week.load : firstEver && week.week_ending >= firstEver);
    const load = total(known.map((week) => week.load));
    const averageWeek = load && round(load / known.length);
    const unscored = sum(lastFour.map((week) => week.without_load));
    const notes = [
        !lastSeven.workouts &&
            "There are no workouts in the last 7 days. That can mean rest, or a watch that hasn't synced.",
        unscored &&
            `${unscored} of the ${sum(lastFour.map((week) => week.workouts))} workouts in the last 4 weeks have no load. The real load was higher, so the comparison with the average week is less certain.`,
        averageWeek &&
            known.length < 4 &&
            `The average uses ${known.length} of the last 4 weeks. The others have no load at all, or are from before the first workout.`,
    ].filter(Boolean);
    return {
        as_of: to,
        last_7_days: lastSeven,
        average_week_of_last_4: averageWeek,
        last_7_days_vs_average_week: lastSeven.load && averageWeek ? round(lastSeven.load / averageWeek, 2) : null,
        latest_workout: workouts[0].date,
        weekly,
        ...(notes.length && { notes }),
        how_to_read: "Load is Garmin's score for how much a workout took out of the body, based on heart rate, and it adds up. " +
            "Against the average week, 1 is a usual week, above 1 is building up and below 1 is easing off. The last 7 days are part of that average. " +
            "Workouts without a load, usually because no heart rate was recorded, can't be counted, so those weeks were harder than they look. " +
            "These are plain sums, so they won't match the weighted Acute Load on a Garmin watch. " +
            "Load is the work done, not how the body is taking it. HRV and sleep show that.",
    };
}
async function getHrv(garmin, args) {
    const range = await readRange(garmin, args, TWELVE_WEEKS);
    const nights = (await garmin.hrv(range)).filter((n) => n.lastNight || n.sevenDayAverage);
    if (!nights.length)
        return nothing("HRV", range);
    const describe = (list) => ({
        nights: list.filter((n) => n.lastNight).length,
        average_ms: average(list.map((n) => n.lastNight)),
    });
    const latest = nights[nights.length - 1];
    return {
        range,
        latest: {
            date: latest.date,
            last_night_ms: latest.lastNight,
            seven_day_average_ms: latest.sevenDayAverage,
            usual_range_ms: latest.baseline && `${latest.baseline.low}-${latest.baseline.high}`,
            garmin_status: latest.status,
        },
        ...describe(nights),
        nights_in_range: (0, dates_1.countDays)(range),
        first_night: nights[0].date,
        nights_by_garmin_status: countBy(nights, (n) => n.status ?? "no status"),
        trend: trend(range, nights, describe),
        how_to_read: "HRV is the variation between heartbeats overnight. It only means something against the person's own usual range, not other people's. " +
            "Garmin's status compares the 7-day average with that range. A 7-day average that stays below it can mean the body isn't recovering, from training, illness, stress, alcohol or poor sleep. " +
            "One low night is normal.",
    };
}
async function getSleep(garmin, args) {
    const range = await readRange(garmin, args, TWELVE_WEEKS);
    const nights = await garmin.nights(range);
    if (!nights.length)
        return nothing("sleep", range);
    const describe = (list) => ({
        nights: list.length,
        average_hours: average(list.map((n) => n.hours), 1),
        average_score: average(list.map((n) => n.score)),
    });
    const hours = nights.map((n) => n.hours);
    const latest = nights[nights.length - 1];
    return {
        range,
        latest: { date: latest.date, hours: round(latest.hours, 1), score: latest.score },
        ...describe(nights),
        nights_in_range: (0, dates_1.countDays)(range),
        first_night: nights[0].date,
        nights_with_score: nights.filter((n) => n.score).length,
        shortest_hours: round(Math.min(...hours), 1),
        longest_hours: round(Math.max(...hours), 1),
        trend: trend(range, nights, describe),
        how_to_read: "Hours are time asleep, without naps. Each night is dated by the morning it ended. The score is Garmin's, out of 100. Averages cover only the nights Garmin recorded.",
    };
}
async function getVo2Max(garmin, args) {
    const range = await readRange(garmin, args, YEAR);
    const readings = await garmin.vo2max(range);
    const [asked] = wordsIn(args.sport);
    const answer = { range };
    for (const sport of asked ? [asked] : ["running", "cycling"]) {
        const list = readings.filter((r) => r.sport === sport);
        if (!list.length) {
            answer[sport] = nothing(`${sport} VO2 max`, range).no_data;
            continue;
        }
        const highestFirst = [...list].sort((a, b) => b.value - a.value);
        const reading = ({ date, value }) => ({ date, vo2max: round(value, 1) });
        answer[sport] = {
            latest: reading(list[list.length - 1]),
            earliest: reading(list[0]),
            highest: reading(highestFirst[0]),
            lowest: reading(highestFirst[highestFirst.length - 1]),
            readings: list.length,
        };
        answer[`${sport}_trend`] = trend(range, list, (rows) => ({
            readings: rows.length,
            average: average(rows.map((r) => r.value), 1),
        })).filter((row) => row.readings);
    }
    return {
        ...answer,
        how_to_read: "VO2 max is Garmin's estimate of aerobic fitness in ml/kg/min. Higher is fitter. It only updates after certain workouts, and running and cycling are estimated separately.",
    };
}
async function getHeartRateZones(garmin) {
    const sets = await garmin.heartRateZones();
    if (!sets.length)
        return { no_data: "No heart rate zones are set up in Garmin." };
    const names = ["zone1_warmup", "zone2_easy", "zone3_aerobic", "zone4_threshold", "zone5_maximum"];
    return {
        zones: sets.map(({ sport, method, floors, max, resting, lactateThreshold }) => ({
            sport,
            based_on: method,
            max_hr: max,
            lactate_threshold_hr: lactateThreshold,
            resting_hr: resting,
            ...Object.fromEntries(names.map((name, i) => {
                const top = i < 4 ? floors[i + 1] - 1 : max;
                return [name, top ? `${floors[i]}-${top} bpm` : `${floors[i]} bpm and up`];
            })),
        })),
    };
}
async function getHealthSummary(garmin) {
    const parts = {
        training_load: getTrainingLoad(garmin, {}),
        hrv: getHrv(garmin, {}),
        sleep: getSleep(garmin, {}),
        vo2_max: getVo2Max(garmin, {}),
        activities: getActivities(garmin, { start_date: (0, dates_1.addDays)(garmin.today(), 1 - YEAR) }),
        heart_rate: getHeartRateZones(garmin),
    };
    const results = await Promise.allSettled(Object.values(parts));
    const failures = results.flatMap((r) => (r.status === "rejected" ? [r.reason] : []));
    if (failures.length === results.length)
        throw failures[0];
    // The other tools have the detail. This keeps the headline numbers.
    const detail = /^(weekly|.*trend|longest|workouts|how_to_read)$/;
    const headlines = (answer) => Object.fromEntries(Object.entries(answer).filter(([key]) => !detail.test(key)));
    return {
        as_of: garmin.today(),
        ...Object.fromEntries(Object.keys(parts).map((name, i) => {
            const result = results[i];
            if (result.status === "fulfilled")
                return [name, headlines(result.value)];
            const why = result.reason instanceof garmin_1.PlainEnglishError ? ` ${result.reason.message}` : "";
            return [name, `Couldn't read this from Garmin.${why}`];
        })),
    };
}
// ============================================================================
// QUESTIONS IN
// ============================================================================
/** With no defaultDays, a missing start_date means all the way back to the first workout. */
async function readRange(garmin, args, defaultDays) {
    for (const name of ["start_date", "end_date"]) {
        if (args[name] && !(0, dates_1.isDay)(args[name])) {
            throw new garmin_1.PlainEnglishError(`${name} has to be a real date, written like 2030-01-31.`);
        }
    }
    const today = garmin.today();
    const end = args.end_date || today;
    const to = end > today ? today : end;
    const start = args.start_date;
    const from = start || (defaultDays ? (0, dates_1.addDays)(to, 1 - defaultDays) : LONG_AGO);
    if (from > today)
        throw new garmin_1.PlainEnglishError(`That's in the future. Today is ${today}.`);
    if (from > to)
        throw new garmin_1.PlainEnglishError("start_date is after end_date.");
    // "Everything" can't mean asking month by month since 2000, so start where this account did.
    // The first workout is one quick request. Sleep can start earlier, so it gets a margin.
    if (from < FIRST_SLEEP_TRACKERS) {
        const first = await garmin.firstWorkoutDay();
        const earliest = first && (0, dates_1.addDays)(first, defaultDays ? -90 : 0);
        if (earliest && from < earliest && earliest <= to) {
            const note = defaultDays
                ? `Starts 90 days before the first workout in Garmin (${first}). To check for anything older, use a start_date from ${FIRST_SLEEP_TRACKERS} on.`
                : "Goes back to the first workout in Garmin.";
            return { from: earliest, to, note };
        }
    }
    return { from, to };
}
// Garmin mixes its own words (road_biking, gravel_cycling, virtual_ride), so they're treated as one.
const SAME_WORD = {
    run: "running",
    ride: "cycling",
    bike: "cycling",
    biking: "cycling",
    walk: "walking",
    hike: "hiking",
    swim: "swimming",
    ski: "skiing",
    climb: "climbing",
};
function wordsIn(text) {
    const words = String(text ?? "").toLowerCase().match(/[a-z0-9]+/g) ?? [];
    return [...new Set(words.map((word) => SAME_WORD[word.replace(/s$/, "")] ?? word))];
}
/** One word can be a whole sport, so "rides" is every kind. More words narrow it: "trail runs". */
function isType(asked) {
    const words = wordsIn(asked);
    return ({ type, group }) => {
        if (words.length === 1 && Object.values(SAME_WORD).includes(words[0])) {
            return group === words[0];
        }
        const own = wordsIn(type);
        return words.every((word) => own.includes(word));
    };
}
// ============================================================================
// ANSWERS OUT
// ============================================================================
function nothing(what, { from, to }) {
    return { no_data: `Garmin has no ${what} from ${from} to ${to}.` };
}
function describeWorkout(workout) {
    const { date, type, meters, seconds, heartRate, load } = workout;
    return {
        date,
        type,
        distance_km: meters && round(meters / 1000, 2),
        duration: seconds && clock(seconds),
        pace: pace(workout),
        avg_hr: heartRate && round(heartRate),
        training_load: load && round(load),
    };
}
function pace({ group, meters, seconds }) {
    if (!meters || !seconds)
        return null;
    const per = (distance) => clock((seconds / meters) * distance).replace(/^0:0?/, "");
    if (["running", "walking", "hiking"].includes(group)) {
        return `${per(1000)}/km (${per(MILE)}/mi)`;
    }
    if (group === "swimming")
        return `${per(100)}/100m`;
    const kmh = (meters / seconds) * 3.6;
    return `${kmh.toFixed(1)} km/h (${((kmh * 1000) / MILE).toFixed(1)} mph)`;
}
function clock(seconds) {
    const whole = Math.round(seconds);
    const two = (n) => String(n).padStart(2, "0");
    return `${Math.floor(whole / 3600)}:${two(Math.floor(whole / 60) % 60)}:${two(whole % 60)}`;
}
/** One row per day, week, month or year, whichever keeps the list short. */
function trend(range, rows, describe, unit = unitFor((0, dates_1.countDays)(range))) {
    return periods(range, unit).map(({ name, from, to }) => ({
        [unit]: name,
        ...describe(rows.filter(({ date }) => date >= from && date <= to)),
    }));
}
function unitFor(days) {
    if (days <= 14)
        return "date";
    if (days <= 100)
        return "week_ending";
    return days <= 3 * 366 ? "month" : "year";
}
function periods(range, unit) {
    if (unit === "month") {
        return (0, dates_1.calendarBlocks)(range, 1).map((block) => ({ ...block, name: block.from.slice(0, 7) }));
    }
    if (unit === "year") {
        return (0, dates_1.calendarBlocks)(range, 12).map((block) => ({ ...block, name: block.from.slice(0, 4) }));
    }
    // Weeks count back from the last day, so the newest one is always complete.
    const size = unit === "date" ? 1 : 7;
    const found = [];
    for (let to = range.to; to >= range.from; to = (0, dates_1.addDays)(to, -size)) {
        found.unshift({ name: to, from: (0, dates_1.addDays)(to, 1 - size), to });
    }
    return found;
}
/** Biggest group first. */
function groupBy(rows, nameOf) {
    const groups = new Map();
    for (const row of rows) {
        const group = groups.get(nameOf(row));
        if (group)
            group.push(row);
        else
            groups.set(nameOf(row), [row]);
    }
    return [...groups].sort((a, b) => b[1].length - a[1].length);
}
function countBy(rows, nameOf) {
    return Object.fromEntries(groupBy(rows, nameOf).map(([name, { length }]) => [name, length]));
}
const round = (value, digits = 0) => Number(value.toFixed(digits));
const sum = (values) => values.reduce((all, value) => all + value, 0);
const measured = (values) => values.filter((value) => value !== null);
/** Null when nothing was measured, because a 0 would look real. The same goes for average. */
function total(values, digits = 0) {
    const known = measured(values);
    return known.length ? round(sum(known), digits) : null;
}
function average(values, digits = 0) {
    const known = measured(values);
    return known.length ? round(sum(known) / known.length, digits) : null;
}
