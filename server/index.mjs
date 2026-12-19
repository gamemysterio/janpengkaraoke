import { createAppServer } from "./app.mjs";
import { logger } from "./logger.mjs";

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || "0.0.0.0";
const allowedOrigins = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const { server, relay } = createAppServer({ allowedOrigins });

server.on("error", (error) => {
  if (error?.code === "EADDRINUSE") {
    logger.error(`port ${PORT} is already in use`, { host: HOST });
  } else {
    logger.error("server error", { message: String(error?.message ?? error) });
  }
  process.exitCode = 1;
});

server.listen(PORT, HOST, () => {
  logger.info("relay + web server started", {
    host: HOST,
    port: PORT,
    wsPath: "/ws",
    allowedOrigins: allowedOrigins.length > 0 ? allowedOrigins : "any",
    logLevel: process.env.LOG_LEVEL || "info",
  });
});

let shuttingDown = false;
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`${signal} received, shutting down`);
    relay.close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  });
}
