"use strict";
// Days are "YYYY-MM-DD" text throughout, so nothing slides to another day with the time zone.
Object.defineProperty(exports, "__esModule", { value: true });
exports.countDays = exports.addDays = void 0;
exports.isDay = isDay;
exports.localDay = localDay;
exports.calendarBlocks = calendarBlocks;
const DAY = 86400000;
const toMs = (day) => Date.parse(`${day}T00:00:00Z`);
const toDay = (ms) => new Date(ms).toISOString().slice(0, 10);
function isDay(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
        return false;
    const ms = toMs(value);
    return !Number.isNaN(ms) && toDay(ms) === value;
}
const addDays = (day, days) => toDay(toMs(day) + days * DAY);
exports.addDays = addDays;
const countDays = ({ from, to }) => (toMs(to) - toMs(from)) / DAY + 1;
exports.countDays = countDays;
/** The date on this computer's clock. Using UTC here would jump to tomorrow every evening in the US. */
function localDay(ms) {
    const date = new Date(ms);
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
        .map((part) => String(part).padStart(2, "0"))
        .join("-");
}
/** The whole calendar months, half-years or years that cover a span. */
function calendarBlocks({ from, to }, months) {
    const [year, month] = from.split("-").map(Number);
    let index = Math.floor((month - 1) / months) * months;
    const firstOf = (monthIndex) => toDay(Date.UTC(year, monthIndex, 1));
    const blocks = [];
    for (; firstOf(index) <= to; index += months) {
        blocks.push({ from: firstOf(index), to: (0, exports.addDays)(firstOf(index + months), -1) });
    }
    return blocks;
}
