import { pino } from 'pino';
import { loadConfig } from './config';
import { buildContainer } from './container';
import { openDatabase } from './db/database';

const config = loadConfig();
const logger = pino({ level: config.LOG_LEVEL });
const db = openDatabase(config.DATABASE_PATH);
const { app, reviews } = buildContainer(config, db, logger);

reviews.closeInterrupted();

const server = app.listen(config.PORT, config.HOST, (error) => {
  if (error) {
    logger.fatal({ err: error }, 'could not start');
    process.exit(1);
  }
  logger.info(`listening on http://${config.HOST}:${config.PORT} (${config.LLM_PROVIDER} model)`);
});

let stopping = false;
function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, 'shutting down');
  // Anything still running after this is closed as interrupted on the next start.
  setTimeout(() => process.exit(0), 5000).unref();
  server.close(() => {
    void reviews.drain().then(() => {
      db.close();
      process.exit(0);
    });
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
