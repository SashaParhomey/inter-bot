import Fastify, { type FastifyError } from "fastify";
import cors from "@fastify/cors";
import sensible from "@fastify/sensible";
import rateLimit from "@fastify/rate-limit";
import {
  hasZodFastifySchemaValidationErrors,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from "fastify-type-provider-zod";
import { ErrorCode, isErrorCode } from "shared";
import authPlugin from "./plugins/auth.js";
import authRoute from "./routes/auth.js";
import caseRoute from "./routes/case.js";
import subscriptionRoute from "./routes/subscription.js";
import internalRoute from "./routes/internal.js";

/** Built separately from `listen()` so integration tests can use `app.inject()`. */
export async function buildApp() {
  const isProd = process.env.NODE_ENV === "production";
  if (isProd && (!process.env.WEBAPP_URL || !process.env.ADMIN_URL)) {
    throw new Error("WEBAPP_URL and ADMIN_URL env are required in production");
  }

  const app = Fastify({
    logger:
      process.env.NODE_ENV === "test"
        ? false
        : {
            level: process.env.LOG_LEVEL ?? "info",
            // never log raw initData or the internal secret
            redact: ["req.headers['x-telegram-init-data']", "req.headers['x-internal-secret']"],
          },
    trustProxy: true,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  // Every error leaves as { ok:false, error:{ code, message } } with a code
  // from the shared enum. Raw exception messages are never sent to clients.
  app.setErrorHandler((err: FastifyError, req, reply) => {
    let status = err.statusCode ?? 500;
    let code: ErrorCode = ErrorCode.Internal;

    if (hasZodFastifySchemaValidationErrors(err) || err.validation) {
      status = 400;
      code = ErrorCode.ValidationFailed;
    } else if (status === 429) {
      code = ErrorCode.RateLimited;
    } else if (status >= 400 && status < 500) {
      if (isErrorCode(err.message)) code = err.message;
      else if (status === 401) code = ErrorCode.Unauthorized;
      else if (status === 403) code = ErrorCode.Forbidden;
      else if (status === 404) code = ErrorCode.NotFound;
      else code = ErrorCode.ValidationFailed;
    } else if (isErrorCode(err.message)) {
      // Deliberate 5xx raised by a route (e.g. 503 subscription_check_failed).
      code = err.message;
    } else {
      status = 500;
      req.log.error({ err }, "unhandled error");
    }
    return reply.code(status).send({ ok: false, error: { code, message: code } });
  });
  app.setNotFoundHandler((_req, reply) =>
    reply.code(404).send({ ok: false, error: { code: ErrorCode.NotFound, message: ErrorCode.NotFound } }),
  );

  await app.register(sensible);
  await app.register(cors, {
    origin: isProd ? [process.env.WEBAPP_URL!, process.env.ADMIN_URL!] : true,
    credentials: false,
  });
  await app.register(rateLimit, {
    global: true,
    max: Number(process.env.RATE_LIMIT_GLOBAL_MAX ?? 300),
    timeWindow: "1 minute",
    // IP only. The initData header is attacker-controlled BEFORE validation,
    // so mixing it into the key would let a client mint a fresh bucket per request.
    keyGenerator: (req) => req.ip,
  });

  await app.register(authPlugin);

  app.get("/health", async () => ({ ok: true }));

  await app.register(authRoute);
  await app.register(caseRoute);
  await app.register(subscriptionRoute);
  await app.register(internalRoute);

  // TODO: /referrals/me, /tasks/*, /gifts/*, /admin/requests, /admin/campaigns, /admin/economy

  return app;
}
