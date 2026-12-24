// Asks questions the way Claude does, through a real MCP client, against a fake Garmin. All data is made up.
process.env.TZ = "America/Los_Angeles";

const assert = require("node:assert/strict");
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { test } = require("node:test");
const { setTimeout: pause } = require("node:timers/promises");
const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const { StdioClientTransport } = require("@modelcontextprotocol/sdk/client/stdio.js");
const { InMemoryTransport } = require("@modelcontextprotocol/sdk/inMemory.js");

const { GarminClient, readApiKey } = require("../dist/garmin.js");
const { createServer } = require("../dist/index.js");
const { startFakeGarmin } = require("./fake-garmin.js");

const TODAY = "2030-06-15";
const NOW = new Date(2030, 5, 15, 21, 30).getTime(); // 9:30 pm, when it's already tomorrow in UTC.

const daysBefore = (day, n) => new Date(Date.parse(day) - n * 86_400_000).toISOString().slice(0, 10);

const TYPE_IDS = {
  running: [1, 17],
  trail_running: [6, 1],
  cycling: [2, 17],
  virtual_ride: [152, 2],
  mountain_biking: [5, 2],
  road_biking: [10, 2],
  treadmill_running: [18, 1],
  stair_climbing: [16, 29],
  yoga: [163, 29],
  resort_skiing_snowboarding_ws: [172, 165],
  bouldering: [174, 29],
};
let nextId = 1;
function workout(day, typeKey, km, minutes, extra) {
  const [typeId, parentTypeId] = TYPE_IDS[typeKey];
  return {
    activityId: nextId++,
    activityName: "Springfield Loop",
    locationName: "Springfield",
    startLatitude: 12.345678,
    startLongitude: 98.765432,
    startTimeLocal: `${day} 07:00:00`,
    activityType: { typeKey, typeId, parentTypeId },
    distance: km * 1000,
    duration: minutes * 60,
    averageHR: 140,
    activityTrainingLoad: 100,
    ...extra,
  };
}
const night = (calendarDate, hours) => ({
  calendarDate,
  sleepTimeSeconds: hours * 3600,
  sleepScores: { overall: { value: 80 } },
});

async function setup(t, data, { timeLimit, slowWait = 0 } = {}) {
  const garmin = await startFakeGarmin(data);
  const logs = [];
  t.mock.method(console, "error", (...line) => logs.push(line.join(" ")));
  const clock = { now: NOW, waits: [] };
  const server = createServer(
    new GarminClient({
      readKey: () => "made-up-key",
      fetch: garmin.fetch,
      now: () => clock.now,
      wait: async (ms) => {
        clock.waits.push(ms);
        await pause(slowWait);
        clock.now += ms;
      },
    }),
    timeLimit
  );
  const client = new Client({ name: "test", version: "1.0.0" });
  const [ours, theirs] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(ours), client.connect(theirs)]);
  t.after(async () => {
    await client.close();
    garmin.close();
    // Whatever a test asks, the log only ever has a tool's name and how long it took.
    for (const line of logs) assert.match(line, /^\[\w+\] (answered|couldn't answer) in \d+ ms$/);
  });
  const ask = async (name, args = {}) => {
    const { content, isError } = await client.callTool({ name, arguments: args });
    return isError ? { error: content[0].text } : JSON.parse(content[0].text);
  };
  return { ask, client, clock, garmin };
}

test("rides means every kind of ride", async (t) => {
  const { ask } = await setup(t, {
    workouts: [
      workout("2030-06-01", "virtual_ride", 20, 40),
      workout("2030-06-02", "mountain_biking", 15, 60),
      workout("2030-06-03", "cycling", 40, 90),
      workout("2030-06-04", "running", 10, 50),
      workout("2030-06-05", "resort_skiing_snowboarding_ws", 30, 240),
      workout("2030-06-06", "bouldering", 0, 60),
    ],
  });

  const rides = await ask("get_activities", { activity_type: "rides" });
  assert.deepEqual(rides.by_type, [
    {
      type: "cycling",
      workouts: 3,
      distance_km: 75,
      hours: 3.2,
      includes: { cycling: 1, mountain_biking: 1, virtual_ride: 1 },
    },
  ]);
  const everything = await ask("get_activities");
  assert.deepEqual(everything.by_type.map((row) => row.type).sort(), [
    "climbing",
    "cycling",
    "running",
    "skiing",
  ]);
});

test("types can be asked for in everyday words, and an unknown one lists what there is", async (t) => {
  const { ask } = await setup(t, {
    workouts: [
      workout("2030-06-01", "road_biking", 40, 90),
      workout("2030-06-02", "virtual_ride", 20, 40),
      workout("2030-06-03", "trail_running", 12, 80),
      workout("2030-06-04", "treadmill_running", 8, 45),
      workout("2030-06-05", "stair_climbing", 0, 20),
    ],
  });
  const typesFor = async (activity_type) =>
    (await ask("get_activities", { activity_type })).workouts?.map((w) => w.type);

  assert.deepEqual(await typesFor("road cycling"), ["road_biking"]);
  assert.deepEqual(await typesFor("trail runs"), ["trail_running"]);
  assert.deepEqual(await typesFor("treadmill"), ["treadmill_running"]);
  assert.deepEqual(await typesFor("bike rides"), ["virtual_ride", "road_biking"]);

  const climbing = await ask("get_activities", { activity_type: "climbing" });
  assert.match(climbing.no_data, /called "climbing"/);
  assert.equal(climbing.types_in_this_range.stair_climbing, 1);
});

test("a short list describes each workout, and what wasn't measured is null", async (t) => {
  const { ask } = await setup(t, {
    workouts: [
      workout("2030-05-05", "running", 42.2, 211, { averageHR: 151.4, activityTrainingLoad: 312.6 }),
      workout("2030-05-06", "virtual_ride", 20, 40, { averageHR: 0, activityTrainingLoad: null }),
      workout("2030-05-07", "yoga", 0, 30),
      workout("2030-06-01", "running", 5, 25),
    ],
  });

  const { workouts } = await ask("get_activities", { start_date: "2030-05-05", end_date: "2030-05-07" });
  assert.deepEqual(workouts, [
    { date: "2030-05-07", type: "yoga", distance_km: null, duration: "0:30:00", pace: null, avg_hr: 140, training_load: 100 },
    { date: "2030-05-06", type: "virtual_ride", distance_km: 20, duration: "0:40:00", pace: "30.0 km/h (18.6 mph)", avg_hr: null, training_load: null },
    { date: "2030-05-05", type: "running", distance_km: 42.2, duration: "3:31:00", pace: "5:00/km (8:03/mi)", avg_hr: 151, training_load: 313 },
  ]);
});

test("with no dates it covers every year, and old ultras don't hide a recent marathon", async (t) => {
  const ultras = [1, 2, 3, 4, 5].map((day) => workout(`2027-02-0${day}`, "trail_running", 60 + day, 600));
  const shortRuns = Array.from({ length: 120 }, (_, i) =>
    workout(daysBefore("2027-06-30", i % 60), "running", 5, 30)
  );
  const { ask } = await setup(t, {
    workouts: [...ultras, ...shortRuns, workout("2029-01-01", "yoga", 0, 30), workout("2030-03-03", "running", 42.2, 211)],
  });

  const all = await ask("get_activities");
  assert.equal(all.range.from, "2027-02-01");
  assert.match(all.range.note, /back to the first workout/);
  assert.equal(all.totals.workouts, 127);
  assert.deepEqual(all.by_year, [
    { year: "2027", workouts: 125, distance_km: 915, hours: 110, types: { running: { workouts: 125, distance_km: 915, hours: 110 } } },
    { year: "2028", workouts: 0, distance_km: null, hours: null, types: {} },
    { year: "2029", workouts: 1, distance_km: null, hours: 0.5, types: { yoga: { workouts: 1, distance_km: null, hours: 0.5 } } },
    { year: "2030", workouts: 1, distance_km: 42.2, hours: 3.5, types: { running: { workouts: 1, distance_km: 42.2, hours: 3.5 } } },
  ]);

  const runs = await ask("get_activities", { activity_type: "running" });
  assert.deepEqual(runs.longest.map((w) => w.date), ["2027-02-05", "2027-02-04", "2027-02-03", "2027-02-02", "2027-02-01", "2030-03-03"]);
});

test("workouts and today go by the local day, even late in the evening", async (t) => {
  const { ask } = await setup(t, {
    workouts: [
      workout(TODAY, "running", 10, 50, {
        startTimeLocal: "2030-06-15 20:00:00",
        startTimeGMT: "2030-06-16 03:00:00",
      }),
    ],
  });
  const answer = await ask("get_activities", { start_date: TODAY });
  assert.deepEqual(answer.range, { from: TODAY, to: TODAY });
  assert.equal(answer.workouts[0].date, TODAY);
});

test("training load adds up, and is honest about gaps", async (t) => {
  const { ask } = await setup(t, {
    workouts: [
      workout("2030-06-15", "running", 10, 50, { activityTrainingLoad: 120.4 }),
      workout("2030-06-10", "virtual_ride", 20, 40, { averageHR: 0, activityTrainingLoad: 0 }),
      workout("2030-06-09", "running", 10, 50, { activityTrainingLoad: 80 }),
      workout("2030-06-08", "running", 10, 50, { activityTrainingLoad: 100 }), // Eight days ago.
      // 26 May to 1 June: a week off. 19 to 25 May: only a workout with no load.
      workout("2030-05-20", "virtual_ride", 20, 40, { activityTrainingLoad: undefined }),
      workout("2030-05-01", "running", 20, 110, { activityTrainingLoad: 400 }),
    ],
  });

  const load = await ask("get_training_load");
  assert.deepEqual(load.last_7_days, { load: 200, workouts: 3, without_load: 1 });
  assert.equal(load.average_week_of_last_4, 100); // (200 + 100 + 0) / 3, without the unknown week.
  assert.equal(load.last_7_days_vs_average_week, 2);
  assert.equal(load.weekly.length, 12);
  assert.deepEqual(load.weekly.slice(-4, -1), [
    { week_ending: "2030-05-25", load: null, workouts: 1, without_load: 1 },
    { week_ending: "2030-06-01", load: null, workouts: 0, without_load: 0 },
    { week_ending: "2030-06-08", load: 100, workouts: 1, without_load: 0 },
  ]);

  // The summary drops the weekly rows, so the warnings have to be there too.
  for (const { notes } of [load, (await ask("get_health_summary")).training_load]) {
    assert.match(notes[0], /^2 of the 5 workouts in the last 4 weeks have no load/);
    assert.match(notes[1], /3 of the last 4 weeks/);
  }
});

test("weeks before the first workout ever aren't counted as rest", async (t) => {
  const { ask } = await setup(t, {
    workouts: [
      workout("2030-06-14", "running", 10, 50, { activityTrainingLoad: 400 }),
      workout("2030-06-06", "running", 10, 50, { activityTrainingLoad: 300 }),
    ],
  });
  const load = await ask("get_training_load");
  assert.equal(load.average_week_of_last_4, 350);
  assert.match(load.notes[0], /2 of the last 4 weeks/);
});

test("HRV, VO2 max and heart rate zones come through", async (t) => {
  const { ask } = await setup(t, {
    hrv: [
      { calendarDate: "2030-06-13", lastNightAvg: 40, weeklyAvg: 50, status: "NONE" },
      { calendarDate: "2030-06-14", lastNightAvg: null, weeklyAvg: 48, status: "UNBALANCED" },
      {
        calendarDate: "2030-06-15",
        lastNightAvg: 44,
        weeklyAvg: 47,
        status: "UNBALANCED",
        baseline: { lowUpper: 45, balancedLow: 49, balancedUpper: 61 },
      },
    ],
    vo2max: [
      { generic: { calendarDate: "2030-01-10", vo2MaxPreciseValue: 41.2, vo2MaxValue: 41 }, cycling: null },
      { generic: { calendarDate: "2030-06-10", vo2MaxPreciseValue: 43.6, vo2MaxValue: 44 }, cycling: null },
      { generic: { calendarDate: "2030-06-12", vo2MaxPreciseValue: 42.9, vo2MaxValue: 43 }, cycling: null },
    ],
    zones: [
      {
        sport: "DEFAULT",
        trainingMethod: "LACTATE_THRESHOLD",
        lactateThresholdHeartRateUsed: 160,
        maxHeartRateUsed: 180,
        zone1Floor: 100,
        zone2Floor: 120,
        zone3Floor: 140,
        zone4Floor: 155,
        zone5Floor: 165,
      },
    ],
  });

  const hrv = await ask("get_hrv", { start_date: "2030-06-12" });
  assert.deepEqual(hrv.latest, {
    date: "2030-06-15",
    last_night_ms: 44,
    seven_day_average_ms: 47,
    usual_range_ms: "49-61",
    garmin_status: "unbalanced",
  });
  assert.equal(hrv.average_ms, 42);
  assert.deepEqual(hrv.nights_by_garmin_status, { unbalanced: 2, "no status": 1 });
  assert.deepEqual(hrv.trend.map((night) => night.average_ms), [null, 40, null, 44]);

  const vo2max = await ask("get_vo2max");
  assert.deepEqual(vo2max.running, {
    latest: { date: "2030-06-12", vo2max: 42.9 },
    earliest: { date: "2030-01-10", vo2max: 41.2 },
    highest: { date: "2030-06-10", vo2max: 43.6 },
    lowest: { date: "2030-01-10", vo2max: 41.2 },
    readings: 3,
  });
  assert.match(vo2max.cycling, /no cycling VO2 max/);

  const { zones } = await ask("get_heart_rate_zones");
  assert.equal(zones[0].max_hr, 180);
  assert.equal(zones[0].zone1_warmup, "100-119 bpm");
  assert.equal(zones[0].zone5_maximum, "165-180 bpm");
});

test("every tool says so when Garmin has nothing, instead of answering zero", async (t) => {
  const { ask, client } = await setup(t);
  const { tools } = await client.listTools();
  assert.equal(tools.length, 7);
  for (const { name } of tools) {
    const text = JSON.stringify(await ask(name));
    assert.match(text, /Garmin has no |"no_data"/, name);
    assert.doesNotMatch(text, /:(0|null)[,}]/, name);
  }
});

test("no tool returns GPS positions, place names or titles", async (t) => {
  const { ask, client } = await setup(t, {
    workouts: Array.from({ length: 20 }, (_, i) => workout(daysBefore(TODAY, i), "running", 10, 50)),
  });
  for (const { name } of (await client.listTools()).tools) {
    assert.doesNotMatch(JSON.stringify(await ask(name)), /Springfield|12\.34|98\.76/, name);
  }
});

test("years of sleep are fetched in pieces Garmin allows, and only once", async (t) => {
  const nights = Array.from({ length: 897 }, (_, i) => night(daysBefore(TODAY, i), i < 7 ? 6 : 8));
  nights[896] = night("2028-01-01", 0); // Worn, but nothing measured.
  const { ask, garmin } = await setup(t, { nights });

  const all = await ask("get_sleep", { start_date: "2028-01-01" });
  assert.equal(all.nights, 896);
  assert.equal(all.trend.length, 30);
  assert.deepEqual(all.trend[0], { month: "2028-01", nights: 30, average_hours: 8, average_score: 80 });

  const before = garmin.requests.length;
  const recent = await ask("get_sleep");
  assert.equal(recent.trend.at(-1).average_hours, 6);
  assert.equal(garmin.requests.length, before);
});

test("everything starts near the first workout, but an explicit start date is honored", async (t) => {
  const { ask } = await setup(t, {
    workouts: [workout("2030-03-01", "running", 5, 30)],
    nights: Array.from({ length: 500 }, (_, i) => night(daysBefore(TODAY, i), 8)),
  });
  const everything = await ask("get_sleep", { start_date: "2000-01-01" });
  assert.equal(everything.first_night, "2029-12-01");
  assert.match(everything.range.note, /anything older, use a start_date/);
  assert.equal((await ask("get_sleep", { start_date: "2029-01-01" })).nights, 500);
});

test("an expired token is replaced quietly", async (t) => {
  const { ask, garmin } = await setup(t, { nights: [night(TODAY, 8)] });
  await ask("get_heart_rate_zones");
  garmin.goodToken = "something newer";
  assert.equal((await ask("get_sleep")).nights, 1);
  assert.equal(garmin.tokens, 2);
});

test("a rejected key is explained without repeating it", async (t) => {
  const { ask, garmin } = await setup(t);
  garmin.rejectKey = true;
  const { error } = await ask("get_sleep");
  assert.match(error, /didn't accept the API key.*connect\.garmin\.com/);
  assert.doesNotMatch(error, /made-up-key/);
});

test("a redirect is never followed, so the key and token stay with Garmin", async (t) => {
  const { ask, garmin } = await setup(t);
  const elsewhere = [302, "", { location: "/elsewhere" }];
  garmin.nextReplies.push(elsewhere, elsewhere);
  assert.match((await ask("get_sleep")).error, /couldn't reach Garmin/);
  assert.ok(!garmin.requests.includes("/elsewhere"));
});

test("only the listed tools can be called", async (t) => {
  const { ask } = await setup(t);
  await ask("get_sleep");
  assert.deepEqual(await ask("constructor"), { error: "There's no tool called constructor." });
});

test("when Garmin says slow down, it waits as long as asked", async (t) => {
  const { ask, clock, garmin } = await setup(t, { nights: [night(TODAY, 8)] });
  await ask("get_heart_rate_zones");
  garmin.nextReplies.push([429, { retryInSeconds: 20 }]);
  assert.equal((await ask("get_sleep", { start_date: TODAY })).nights, 1);
  assert.deepEqual(clock.waits, [21_000]);
});

test("a question that runs out of time can be asked again and carries on", async (t) => {
  const { ask, garmin } = await setup(t, { nights: [night(TODAY, 8)] }, { timeLimit: 50, slowWait: 200 });
  garmin.nextReplies.push([429, { retryInSeconds: 1 }]);
  assert.match((await ask("get_sleep", { start_date: TODAY })).error, /same request again/);
  await pause(300);
  const requests = garmin.requests.length;
  assert.equal((await ask("get_sleep", { start_date: TODAY })).nights, 1);
  assert.equal(garmin.requests.length, requests);
});

test("the key comes from the environment first, then the key file", async (t) => {
  const { HOME, GARMIN_PERSONAL_API_KEY } = process.env;
  const home = mkdtempSync(join(tmpdir(), "garmin-test-"));
  t.after(() => {
    process.env.HOME = HOME;
    delete process.env.GARMIN_PERSONAL_API_KEY;
    if (GARMIN_PERSONAL_API_KEY !== undefined) process.env.GARMIN_PERSONAL_API_KEY = GARMIN_PERSONAL_API_KEY;
    rmSync(home, { recursive: true });
  });
  mkdirSync(join(home, ".config/garmin"), { recursive: true });
  writeFileSync(join(home, ".config/garmin/connect-personal-api-key"), "from-file\n");
  process.env.HOME = home;

  delete process.env.GARMIN_PERSONAL_API_KEY;
  assert.equal(readApiKey(), "from-file");
  process.env.GARMIN_PERSONAL_API_KEY = "from-environment";
  assert.equal(readApiKey(), "from-environment");
});

test("the built server starts without a usable key and says what to do", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "garmin-test-"));
  t.after(() => rmSync(home, { recursive: true }));
  const cases = [
    [{}, /no Garmin API key yet.*connect\.garmin\.com/],
    [{ GARMIN_PERSONAL_API_KEY: "" }, /GARMIN_PERSONAL_API_KEY is empty/],
    [{ GARMIN_PERSONAL_API_KEY: "made-up\nkey" }, /only the key, on one line/],
  ];
  for (const [env, expected] of cases) {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [join(__dirname, "../dist/index.js")],
      env: { HOME: home, ...env },
      stderr: "pipe",
    });
    let output = "";
    transport.stderr.on("data", (text) => (output += text));
    const client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(transport);
    const { content, isError } = await client.callTool({ name: "get_sleep", arguments: {} });
    await client.close();
    assert.ok(isError);
    assert.match(content[0].text, expected);
    assert.doesNotMatch(content[0].text + output, /made-up/);
  }
});
