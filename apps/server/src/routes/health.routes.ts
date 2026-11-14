
import { Router } from "express";

const healthRouter = Router();

healthRouter.get("/", (_req, res) => {
  res.status(200).json({
    success: true,
    service: "backtrack-api",
    status: "healthy",
    timestamp: new Date().toISOString()
  });
});

export { healthRouter };
