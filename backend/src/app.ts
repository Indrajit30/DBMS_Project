import { randomUUID } from "node:crypto";
import express from "express";
import { fileURLToPath } from "node:url";
import { managerRouter } from "./modules/manager/routes.js";
import { authRouter } from "./auth/routes.js";
import { transferRouter } from "./transfers/routes.js";
import { warehouseRouter } from "./warehouse/routes.js";
import { pool } from "./db/pool.js";
import { ApiError, errorHandler } from "./shared/errors.js";

import { catalogRouter } from "./modules/catalog/routes.js";
import { ordersRouter } from "./modules/orders/routes.js";

export const app = express();

app.disable("x-powered-by");
app.use((request, response, next) => {
  request.requestId = randomUUID();
  response.setHeader("x-request-id", request.requestId);
  next();
});
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", async (_request, response, next) => {
  try {
    await pool.query("SELECT 1");
    response.json({
      status: "ok",
      revision: process.env.RENDER_GIT_COMMIT ?? null,
    });
  } catch (error) {
    next(error);
  }
});

app.use("/api/auth", authRouter);
app.use("/api/manager", managerRouter);
app.use("/api/products", catalogRouter);
app.use("/api", ordersRouter);
app.use("/api/transfers", transferRouter);
app.use("/api/warehouse", warehouseRouter);
app.use(
  express.static(
    fileURLToPath(new URL("../../apps/web/dist/", import.meta.url)),
  ),
);
app.use((_request, _response, next) =>
  next(new ApiError(404, "NOT_FOUND", "Route not found")),
);
app.use(errorHandler);
