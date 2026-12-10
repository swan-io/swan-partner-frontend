import { BadStatusError, EmptyResponseError, NetworkError, TimeoutError } from "@bloodyowl/request";
import { match, P } from "ts-pattern";

type Context = Record<string, string>;

// 400 usually means an invalid query (a frontend bug), 403 and 429 a permission or rate-limit
// problem: they stay errors. Other 4xx are expected from user actions.
const ERROR_4XX_STATUSES = new Set([400, 403, 429]);

type Logger = {
  info: (message: string, context?: Context) => void;
  warn: (message: string, context?: Context) => void;
  error: (error: unknown, context?: Context) => void;
};

// Only `log.error` reaches Faro as an exception, which the error alerts count.
// Network, timeout, empty-response and expected 4xx failures go out as info/warn logs.
export const logClientError = (error: unknown, context: Context, log: Logger) =>
  match(error)
    .with(P.instanceOf(NetworkError), () => log.info("Network error occurred", context))
    .with(P.instanceOf(TimeoutError), () => log.info("Request timed out", context))
    .with(P.instanceOf(EmptyResponseError), () =>
      log.warn("Empty response error occurred", context),
    )
    .with(P.instanceOf(BadStatusError), ({ status }) =>
      status < 500 && !ERROR_4XX_STATUSES.has(status)
        ? log.info(`Bad status error occurred with status ${status}`, context)
        : log.error(error, context),
    )
    .otherwise(() => log.error(error, context));
