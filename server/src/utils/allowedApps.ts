import type { AppName } from "../app";

/**
 * Tells whether a route can be served to the app the request comes from.
 *
 * A route with no `allowedApps` is open to every app. A route with `allowedApps`
 * is only served on the hosts of those apps: a request from any other host
 * (or from an unknown host) is refused.
 */
export const isRouteAllowedForApp = (
  allowedApps: readonly AppName[] | undefined,
  appName: AppName | undefined,
): boolean => {
  if (allowedApps == null) {
    return true;
  }
  return appName != null && allowedApps.includes(appName);
};
