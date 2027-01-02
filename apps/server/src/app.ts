import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import { toNodeHandler } from "better-auth/node";

import { env } from "@backtrack/config";

import { ApiError } from "./errors.js";
import { auth } from "./auth/index.js";
import { errorMiddleware } from "./middleware/error.middleware.js";
import {
  githubCallbackRouter,
  workspaceGithubRouter
} from "./routes/github.routes.js";
import { actionsRouter } from "./routes/actions.routes.js";
import { healthRouter } from "./routes/health.routes.js";
import { inboxRouter } from "./routes/inbox.routes.js";
import { evidenceRouter } from "./routes/intelligence-evidence.routes.js";
import { intelligenceRouter } from "./routes/intelligence.routes.js";
import { notificationsRouter } from "./routes/notifications.routes.js";
import { operationsRouter } from "./routes/operations.routes.js";
import { policyRouter } from "./routes/policy.routes.js";
import { repositoryRouter } from "./routes/repository.routes.js";
import { savedViewsRouter } from "./routes/saved-views.routes.js";
import { syncRouter } from "./routes/sync.routes.js";
import { webhookRouter } from "./routes/webhook.routes.js";
import { workspaceRouter } from "./routes/workspace.routes.js";
import { semantic } from "./routes/semantic.routes.js";
import { workspaceAI } from "./routes/workspace-ai.routes.js";

const app: Express = express();

app.disable("x-powered-by");
app.use(helmet());

app.use(
  cors({
    origin: env.CORS_ORIGIN,
    credentials: true
  })
);

// Better Auth must see the raw request stream, so it is mounted before
// express.json(). Express 5 uses the named wildcard syntax.
app.all("/api/auth/*splat", toNodeHandler(auth));

// GitHub signs the exact request bytes, so the webhook router installs its own
// raw-body reader and MUST be mounted before express.json(). It is also public:
// authenticity comes from the HMAC signature, not a session.
app.use("/api/v1", webhookRouter);

// CORS governs response visibility. Reject untrusted browser writes before
// parsing bodies, including simple form submissions to bodyless routes.
const workspaceOrigin = new URL(env.FRONTEND_URL).origin;
app.use("/api/v1/workspaces", (request, _response, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return next();
  const origin = request.get("origin");
  if (origin !== undefined ? origin !== workspaceOrigin : request.get("sec-fetch-site") === "cross-site") {
    return next(new ApiError(403, "FORBIDDEN", "Untrusted workspace request origin."));
  }
  next();
});

app.use("/api/v1/workspaces", workspaceAI);
app.use(express.json({ limit: "1mb" }));
app.use("/api/v1/workspaces", semantic);

app.use("/api/v1/health", healthRouter);
app.use("/api/v1/workspaces", workspaceRouter);
app.use("/api/v1/workspaces", intelligenceRouter);
app.use("/api/v1/workspaces", evidenceRouter);
app.use("/api/v1/workspaces", inboxRouter);
app.use("/api/v1/workspaces", actionsRouter);
app.use("/api/v1/workspaces", savedViewsRouter);
app.use("/api/v1/workspaces", notificationsRouter);
app.use("/api/v1/workspaces", policyRouter);
app.use("/api/v1/workspaces", operationsRouter);
app.use("/api/v1/workspaces", workspaceGithubRouter);
app.use("/api/v1/workspaces", repositoryRouter);
app.use("/api/v1/workspaces", syncRouter);
app.use("/api/v1", githubCallbackRouter);

app.use((_req, res) => {
  res.status(404).json({
    success: false,
    message: "Route not found"
  });
});

app.use(errorMiddleware);

export { app };
