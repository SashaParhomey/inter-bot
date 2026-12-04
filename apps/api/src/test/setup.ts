/**
 * Vitest setup: runs before every test file.
 * Integration tests TRUNCATE tables, so refuse to run against anything that
 * is not obviously a throwaway database.
 */
process.env.NODE_ENV = "test";
process.env.RATE_LIMIT_GLOBAL_MAX ??= "100000"; // every inject() shares one IP
process.env.BOT_TOKEN ??= "123456:test-bot-token";
process.env.INTERNAL_SECRET ??= "test-internal-secret";
process.env.BOT_INTERNAL_URL ??= "http://bot.invalid";
process.env.DATABASE_URL ??= "postgresql://inter:inter@localhost:5432/inter_test?schema=public";

const dbName = new URL(process.env.DATABASE_URL).pathname.replace(/^\//, "");
if (!dbName.endsWith("_test")) {
  throw new Error(
    `Refusing to run integration tests against database "${dbName}": its name must end with "_test".`,
  );
}
