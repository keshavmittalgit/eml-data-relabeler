import pino from "pino";

const logFilePath = "pipeline.log";

const streams = [
  // 1. Write everything (including very detailed payloads) to the log file
  {
    level: "debug",
    stream: pino.destination({ dest: logFilePath, sync: true }),
  },
  // 2. Write concise messages to console (hide large errors, stack traces, and payloads)
  {
    level: "info",
    stream: pino.transport({
      target: "pino-pretty",
      options: {
        colorize: true,
        ignore: "pid,hostname,error,cause,stack,details,rawResult,violations,data$,response$,body$,error$", // Hide huge error details/stacktraces in terminal
        translateTime: "SYS:standard",
      },
    }) as any,
  },
];

export const logger = pino(
  {
    level: "debug", // Capture debug level so the file gets everything
  },
  pino.multistream(streams)
);
