const { DateTime } = require("luxon");
const { normalizeTimeZone } = require("./timezone");

const fail = (message, status = 400) =>
    Object.assign(new Error(message), { status });

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

const resolveMonth = (month, timeZone) => {
    if (!month) {
        return DateTime.now()
            .setZone(normalizeTimeZone(timeZone))
            .toFormat("yyyy-MM");
    }
    if (!MONTH_PATTERN.test(month)) {
        throw fail("month debe tener el formato YYYY-MM");
    }
    return month;
};

const monthBounds = (key) => {
    const [year, month] = key.split("-").map(Number);
    return {
        from: new Date(Date.UTC(year, month - 1, 1)),
        to: new Date(Date.UTC(year, month, 1)),
    };
};

module.exports = { MONTH_PATTERN, resolveMonth, monthBounds };
