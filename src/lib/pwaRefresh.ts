/**
 * Keeps installed/PWA visitors on the newest build and asks the service worker
 * for a fresh shell whenever the site is opened or brought back to the front.
 * A controller swap only reloads when an older worker was already in charge,
 * so a first-time install never refreshes in a loop.
 */
export const SW_UPDATE_INTERVAL_MS = 5 * 60 * 1000;

export function installPwaRefresh(): () => void {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return () => {};

  let reloading = false;
  const hadController = Boolean(navigator.serviceWorker.controller);
  const onControllerChange = () => {
    if (!hadController || reloading) return;
    reloading = true;
    window.location.reload();
  };

  const checkForUpdate = () => {
    if (document.visibilityState !== "visible") return;
    navigator.serviceWorker
      .getRegistration()
      .then((registration) => registration?.update())
      .catch(() => {
        /* offline or registration unavailable */
      });
  };

  navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
  window.addEventListener("pageshow", checkForUpdate);
  window.addEventListener("online", checkForUpdate);
  document.addEventListener("visibilitychange", checkForUpdate);
  const timer = window.setInterval(checkForUpdate, SW_UPDATE_INTERVAL_MS);

  return () => {
    navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    window.removeEventListener("pageshow", checkForUpdate);
    window.removeEventListener("online", checkForUpdate);
    document.removeEventListener("visibilitychange", checkForUpdate);
    window.clearInterval(timer);
  };
}
