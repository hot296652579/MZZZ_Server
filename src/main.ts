import { buildApp } from './app.js';
import { config } from './config.js';
import { ensureSchema } from './db/migrate.js';

const app = buildApp();

ensureSchema()
  .catch((err) => {
    app.log.error(err);
  })
  .finally(() => {
    app.listen({ port: config.port, host: '0.0.0.0' }).catch((err) => {
      app.log.error(err);
      process.exit(1);
    });
  });
