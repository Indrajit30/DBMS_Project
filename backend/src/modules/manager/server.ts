// Runs the shared API with the manager routes added, without editing the shared app.ts.
// Delete this file once Member 1 mounts managerRouter there (see docs/requests/manager.md).
import express, { type RequestHandler } from "express";
import { app } from "../../app.js";
import { config } from "../../config.js";
import { errorHandler } from "../../shared/errors.js";
import { randomUUID } from "node:crypto";
import { managerRouter } from "./routes.js";

export const managerApp = express();
managerApp.disable("x-powered-by");
const trace: RequestHandler = (req, res, next) => { req.requestId = randomUUID(); res.setHeader("x-request-id", req.requestId); next(); };
managerApp.use("/api/manager", trace, express.json({ limit: "1mb" }), managerRouter, errorHandler);
managerApp.use(app);

if (process.argv[1]?.endsWith("manager/server.ts")) managerApp.listen(config.PORT, () => console.log(`API with manager routes on port ${config.PORT}`));
