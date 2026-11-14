
import express from "express";
import cors from "cors";
import helmet from "helmet";

import { healthRouter } from "./routes/health.routes.js";
import { errorMiddleware } from "./middleware/error.middleware.js";

const app:Express= express();

app.use(helmet());

app.use(
  cors({
    origin: process.env.CORS_ORIGIN ?? "http://localhost:5173"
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
