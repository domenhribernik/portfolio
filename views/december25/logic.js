//? Pure decisions for planning December 25. Every time is minutes after
//? midnight on the 25th, so half past midnight that night is 1470.

//? When the page opens: the same hour as data-opens in index.html.
export const DAY_START = 10 * 60;
export const DAY_END = 24 * 60 + 30;
export const STEP = 5;

export function parseClock(text) {
    const match = /^(\d{1,2}):(\d\d)$/.exec(text ?? '');
    return match ? match[1] * 60 + +match[2] : null;
}

export function formatClock(minutes) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;
}

//? Minutes into the day, in the page's own time zone (the offset written into
//? data-opens), not the phone's. Anything before the opening counts as
//? the opening: the page is shut until then, so it can only be a preview.
export function minutesInto(opensIso, now) {
    const midnight = Date.parse(opensIso.replace(/T\d\d:\d\d:\d\d/, 'T00:00:00'));
    const minutes = Math.floor((now - midnight) / 60000 / STEP) * STEP;
    return Math.max(DAY_START, minutes);
}

const endOf = (item) => item.at + item.lasts;

//? The first moment from `at` on that is not in the middle of something.
export function nextFree(plan, at) {
    for (const item of [...plan].sort((a, b) => a.at - b.at)) {
        if (at >= item.at && at < endOf(item)) at = endOf(item);
    }
    return at;
}

//? from/until are when an activity may start, not when it must be over.
export function fits(activity, at, plan) {
    return at >= activity.from && at <= activity.until
        && plan.every((item) => at >= endOf(item) || at + activity.lasts <= item.at);
}

export function firstFit(activity, from, plan) {
    const starts = [Math.max(from, activity.from), ...plan.map(endOf).filter((end) => end > from)];
    const good = starts.filter((at) => fits(activity, at, plan));
    return good.length ? Math.min(...good) : null;
}

//? What a patch should say about itself at the time being looked at:
//?   picked   already in the plan
//?   missed   its hours are over for real
//?   open     can start at `at`
//?   other    cannot start at `at`, but can at `start`
//?   full     its hours are not over, the plan has just filled them
export function choiceState(activity, { at, now, plan }) {
    const picked = plan.find((item) => item.id === activity.id);
    if (picked) return { state: 'picked', start: picked.at };
    if (now > activity.until) return { state: 'missed' };
    if (fits(activity, at, plan)) return { state: 'open', start: at };
    const start = firstFit(activity, at, plan) ?? firstFit(activity, now, plan);
    return start === null ? { state: 'full' } : { state: 'other', start };
}

export function addToPlan(plan, activity, at) {
    return [...plan.filter((item) => item.id !== activity.id), { id: activity.id, at, lasts: activity.lasts }]
        .sort((a, b) => a.at - b.at);
}

//? A saved plan, minus anything the page no longer knows.
export function restorePlan(json, activities) {
    let saved;
    try { saved = JSON.parse(json); } catch { return []; }
    if (!Array.isArray(saved)) return [];
    return saved.reduce((plan, item) => {
        const activity = activities.find((one) => one.id === item?.id);
        return activity && Number.isInteger(item.at) ? addToPlan(plan, activity, item.at) : plan;
    }, []);
}
