import { env } from "@backtrack/config";
import pino from "pino";

export const logger = pino({
  level: env.LOG_LEVEL,

  // Pretty output is a development convenience only. Production always emits
  // newline-delimited JSON so log shippers can parse it.
  transport:
    env.NODE_ENV === "production"
      ? undefined
      : {
          target: "pino-pretty",
          options: {
            colorize: true,
            translateTime: "SYS:standard",
            ignore: "pid,hostname"
          }
        }
});
