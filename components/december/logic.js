//? Pure decisions for the four December pages: when a page opens, and how the
//? time left splits into the one big number and the smaller ones under it.

//? Developer override, on every page:
//?   ?unlock      open right now
//?   ?unlock=10   count down from 10 seconds, then open (to watch the reveal)
export function opensAt(search, scheduled, now) {
    const param = new URLSearchParams(search).get('unlock');
    if (param === null) return scheduled;
    const seconds = Number(param);
    return now + (seconds > 0 ? seconds * 1000 : 0);
}

const UNITS = [
    { size: 86400, one: 'DAY', many: 'DAYS' },
    { size: 3600, one: 'HOUR', many: 'HOURS', short: 'H' },
    { size: 60, one: 'MINUTE', many: 'MINUTES', short: 'M' },
    { size: 1, one: 'SECOND', many: 'SECONDS', short: 'S' },
];

//? The biggest unit that is not zero leads; everything smaller follows it.
//? Rounded up, so "0 seconds" and the opening are the same instant.
export function timeLeft(target, now) {
    let left = Math.max(0, Math.ceil((target - now) / 1000));
    const counts = UNITS.map((unit) => {
        const value = Math.floor(left / unit.size);
        left -= value * unit.size;
        return { ...unit, value };
    });
    let lead = counts.findIndex((unit) => unit.value > 0);
    if (lead === -1) lead = counts.length - 1;
    const { value, one, many } = counts[lead];
    return {
        lead: { value, word: value === 1 ? one : many },
        rest: counts.slice(lead + 1).map((unit) => ({
            digits: String(unit.value).padStart(2, '0'),
            word: unit.short,
        })),
        spoken: counts.slice(lead)
            .map((u) => `${u.value} ${(u.value === 1 ? u.one : u.many).toLowerCase()}`)
            .join(', '),
    };
}

//? True on the day itself, before noon. Judged in the page's own time zone
//? (the offset written into data-opens), not the phone's.
export function isSameDay(scheduledIso, now) {
    const offset = /([+-])(\d\d):(\d\d)$/.exec(scheduledIso);
    const minutes = offset ? (offset[1] === '-' ? -1 : 1) * (offset[2] * 60 + +offset[3]) : 0;
    return new Date(now + minutes * 60000).toISOString().slice(0, 10) === scheduledIso.slice(0, 10);
}
