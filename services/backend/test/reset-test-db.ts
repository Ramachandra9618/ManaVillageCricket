/** Rebuilds the *_test database from migrations (used by the web E2E setup). Refuses any other database. */
import globalSetup from './integration/global-setup';

globalSetup().catch((e) => {
  console.error(e);
  process.exit(1);
});
