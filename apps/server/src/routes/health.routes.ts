import { Router } from "express";

import { prisma } from "@backtrack/database";

const healthRouter = Router();

healthRouter.get("/", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.status(200).json({
      success: true,
      service: "backtrack-api",
      status: "healthy",
      checks: { database: "ok" },
      timestamp: new Date().toISOString()
    });
  } catch {
    res.status(503).json({
      success: false,
      service: "backtrack-api",
      status: "unhealthy",
      checks: { database: "unavailable" },
      timestamp: new Date().toISOString()
    });
  }
});

export { healthRouter };
