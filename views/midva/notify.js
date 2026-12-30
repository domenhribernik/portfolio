// views/midva: this device and its notifications. What to offer is decided by
// noticeStep() in logic.js, this only asks the browser and does the talking.
import { isIphone } from './logic.js';

const able = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
// Registered on every visit, so it is ready by the time somebody taps the button.
const worker = 'serviceWorker' in navigator
    ? navigator.serviceWorker.register('./sw.js').then(() => navigator.serviceWorker.ready).catch(() => null)
    : Promise.resolve(null);
let subscribed = null; // not known until this visit has checked

export const device = () => ({
    iphone: isIphone(navigator),
    installed: navigator.standalone === true || matchMedia('(display-mode: standalone)').matches,
    able,
    permission: able ? Notification.permission : 'denied',
    subscribed,
});

const bytes = (key) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const same = (buffer, key) => !!buffer && String(new Uint8Array(buffer)) === String(key);

async function subscribe(key, save) {
    const { pushManager } = await worker;
    const wanted = bytes(key);
    let subscription = await pushManager.getSubscription();
    // Made for an older server key, so nothing sent now would reach it.
    if (subscription && !same(subscription.options.applicationServerKey, wanted)) {
        await subscription.unsubscribe();
        subscription = null;
    }
    subscription ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: wanted });
    await save(subscription.toJSON());
    subscribed = true;
}

/** Call straight from a tap: on an iPhone the question only appears then. Resolves to whether they said yes. */
export async function turnOn(key, save) {
    if (await Notification.requestPermission() !== 'granted') return false;
    await subscribe(key, save);
    return true;
}

/** Once a visit, for someone who already said yes: subscriptions get replaced and lost on their own. */
export async function keepOn(key, save) {
    if (!able || !key || Notification.permission !== 'granted') return;
    await subscribe(key, save).catch(() => { subscribed = false; });
}

/** What the service worker says while the page is open. */
export function onNotice(run) {
    navigator.serviceWorker?.addEventListener('message', ({ data }) => run(data ?? {}));
}
