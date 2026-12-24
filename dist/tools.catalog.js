"use strict";
// src/tools.catalog.ts
// Claude picks tools from these descriptions alone, so they say when to use each one and what to pair it with.
Object.defineProperty(exports, "__esModule", { value: true });
exports.TOOL_CATALOG = void 0;
const startDate = (missing) => ({
    type: "string",
    description: `First day to include (YYYY-MM-DD). ${missing}`,
});
const END_DATE = {
    type: "string",
    description: "Last day to include (YYYY-MM-DD). Defaults to today.",
};
const NIGHTS = {
    start_date: startDate("Defaults to 12 weeks before end_date. For everything on record, use 2000-01-01."),
    end_date: END_DATE,
};
const TREND = "The trend is every night for up to two weeks, then by week, month or year as the range grows. " +
    "A night has the date of the morning it ended, so the night before a race has the race's date.";
exports.TOOL_CATALOG = [
    {
        name: "get_health_summary",
        description: "Headline numbers from everything in Garmin: training load, HRV, sleep, VO2 max, workouts and max heart rate. " +
            "Use it for broad questions such as 'How am I doing?'. " +
            "It has no trends, so for 'Am I overtraining?' use get_training_load, get_hrv and get_sleep instead.",
        inputSchema: { type: "object", properties: {} },
    },
    {
        name: "get_activities",
        description: "Workouts: totals by type, and single workouts with date, type, distance in km, duration, pace, average heart rate and training load. " +
            "Use it for 'How did my marathon go?', 'What was my longest ride?', 'Compare my running and cycling this year' or 'How far back does my data go, and what has changed?'. " +
            "With no dates it covers every workout on record. A range over a year also comes back year by year, with the types in each. " +
            "If 15 or fewer workouts match, it lists them all. If more do, it gives the longest of each type, by distance, or by time for types without one. " +
            "To find a race, ask for its sport: that gives the five longest and the longest of each year. " +
            "A null means Garmin has no value.",
        inputSchema: {
            type: "object",
            properties: {
                start_date: startDate("Leave out to go back to the very first workout."),
                end_date: END_DATE,
                activity_type: {
                    type: "string",
                    description: "A whole sport ('running', 'cycling', 'walking', 'hiking', 'swimming', 'skiing', 'climbing') or one kind of it ('trail_running', 'virtual_ride', 'strength_training'). 'cycling' covers every kind of ride: road, gravel, mountain and virtual.",
                },
            },
        },
    },
    {
        name: "get_training_load",
        description: "How hard the training has been: Garmin's training load for the last 7 days, the average week of the last 4, and each of the last 12 weeks. " +
            "Start here for 'Am I overtraining?' and any question about fatigue, recovery, building up or tapering. " +
            "Load is only half the answer because it can't show how the body is coping, so call get_hrv and get_sleep too before you answer. " +
            "All three cover the same 12 weeks unless you change the dates.",
        inputSchema: {
            type: "object",
            properties: {
                end_date: {
                    type: "string",
                    description: "Last day to include (YYYY-MM-DD). Defaults to today. To look at a taper, use the day before the race.",
                },
                weeks: {
                    type: "integer",
                    minimum: 4,
                    maximum: 52,
                    description: "How many weeks to show, counting back from end_date. Defaults to 12.",
                },
            },
        },
    },
    {
        name: "get_hrv",
        description: "Overnight heart rate variability (HRV): the latest night and 7-day average against the person's usual range, Garmin's status, and the trend. " +
            "HRV shows whether the body is recovering. " +
            "For 'Am I overtraining?' and questions about fatigue, recovery, stress or readiness, use it with get_training_load and get_sleep. " +
            TREND,
        inputSchema: { type: "object", properties: NIGHTS },
    },
    {
        name: "get_sleep",
        description: "Sleep: hours and Garmin's sleep score for the latest night, the average for the range, and the trend. " +
            "Poor sleep is both a cause and a sign of poor recovery, so for 'Am I overtraining?' and questions about fatigue or recovery, use it with get_training_load and get_hrv. " +
            TREND,
        inputSchema: { type: "object", properties: NIGHTS },
    },
    {
        name: "get_vo2max",
        description: "VO2 max, Garmin's estimate of aerobic fitness in ml/kg/min, for running and cycling: latest, highest, lowest and the trend. " +
            "Use it for 'What's my VO2 max?' or 'Am I getting fitter?'.",
        inputSchema: {
            type: "object",
            properties: {
                start_date: startDate("Defaults to 12 months before end_date. For everything on record, use 2000-01-01."),
                end_date: END_DATE,
                sport: {
                    type: "string",
                    enum: ["running", "cycling"],
                    description: "Leave out for both.",
                },
            },
        },
    },
    {
        name: "get_heart_rate_zones",
        description: "Personal heart rate zones, max heart rate and lactate threshold heart rate, as set up in Garmin. " +
            "Use them to judge how hard a workout's average heart rate was.",
        inputSchema: { type: "object", properties: {} },
    },
];
