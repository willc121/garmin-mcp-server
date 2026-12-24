// A stand-in for Garmin's Personal API. All of its data is made up, and it has the real one's limits.
const http = require("node:http");

const GARMIN = "https://personal.connectapi.garmin.com";
const DAY = 86_400_000;

const days = (from, to) => (Date.parse(to) - Date.parse(from)) / DAY + 1;
const between = (from, to) => (row) => row.calendarDate >= from && row.calendarDate <= to;

async function startFakeGarmin({ workouts = [], nights = [], hrv = [], vo2max = [], zones = [] } = {}) {
  const fake = { requests: [], keys: [], tokens: 0, goodToken: null, rejectKey: false, nextReplies: [] };

  const reply = (url, headers) => {
    const { pathname: path, searchParams: query } = url;
    if (path.startsWith("/personalapitoken-service/")) {
      fake.keys.push(headers.authorization);
      if (headers.accept !== "*/*") return [406];
      if (fake.rejectKey) return [401];
      const payload = Buffer.from(JSON.stringify({ exp: 4102444800, n: ++fake.tokens }));
      fake.goodToken = `made.${payload.toString("base64url")}.up`;
      return [200, fake.goodToken];
    }
    if (headers.authorization !== `Bearer ${fake.goodToken}`) return [401];

    if (path.startsWith("/activitylist-service/")) {
      const limit = Number(query.get("limit"));
      if (limit > 100) return [500];
      const from = query.get("startDate") ?? "0000";
      const to = query.get("endDate") ?? "9999";
      const found = workouts
        .filter(({ startTimeLocal: at }) => at.slice(0, 10) >= from && at.slice(0, 10) <= to)
        .sort((a, b) => b.startTimeLocal.localeCompare(a.startTimeLocal));
      if (query.get("sortOrder") === "asc") found.reverse();
      return [200, found.slice(Number(query.get("start"))).slice(0, limit)];
    }
    if (path.startsWith("/sleep-service/")) {
      const [from, to] = [query.get("startDate"), query.get("endDate")];
      if (days(from, to) > 31) return [400, {}];
      // The real one adds an entry like this for a night that hasn't happened yet.
      return [200, [...nights.filter(between(from, to)), { calendarDate: null, sleepNeed: {} }]];
    }
    const [from, to] = path.split("/").slice(-2);
    if (path.startsWith("/hrv-service/")) {
      if (days(from, to) > 367) return [400, {}];
      const hrvSummaries = hrv.filter(between(from, to));
      return hrvSummaries.length ? [200, { hrvSummaries }] : [204];
    }
    if (path.startsWith("/metrics-service/")) {
      if (days(from, to) > 367) return [400, {}];
      return [200, vo2max.filter((row) => between(from, to)(row.generic ?? row.cycling))];
    }
    if (path.startsWith("/biometric-service/")) return [200, zones];
    return [404];
  };

  const server = http.createServer((request, response) => {
    fake.requests.push(request.url);
    const [status, body, headers] =
      fake.nextReplies.shift() ?? reply(new URL(request.url, GARMIN), request.headers);
    response.writeHead(status, headers);
    response.end(typeof body === "string" ? body : body && JSON.stringify(body));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

  // The server under test has Garmin's address built in. This is the only way around it.
  fake.fetch = (url, init) => {
    if (!url.startsWith(`${GARMIN}/`)) throw new Error(`Tried to reach ${url}`);
    return fetch(url.replace(GARMIN, `http://127.0.0.1:${server.address().port}`), init);
  };
  fake.close = () => {
    server.closeAllConnections();
    server.close();
  };
  return fake;
}

module.exports = { startFakeGarmin };
