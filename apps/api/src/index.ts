import { buildApp } from "./app.js";

const app = await buildApp();
const port = Number(process.env.API_PORT ?? 3001);

try {
  await app.listen({ host: "0.0.0.0", port });
  app.log.info(`api up on :${port}`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
