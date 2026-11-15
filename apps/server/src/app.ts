import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";

import { env } from "@backtrack/config";

import { errorMiddleware } from "./middleware/error.middleware.js";
import { healthRouter } from "./routes/health.routes.js";

const app: Express = express();

app.use(helmet());

app.use(
  cors({
    origin: env.CORS_ORIGIN
  })
);

app.use(express.json({ limit: "1mb" }));

app.use("/api/v1/health", healthRouter);

app.use((_req, res) => {
  res.status(404).json({
    success: false,
    message: "Route not found"
  });
});

app.use(errorMiddleware);

export { app };
