import "dotenv/config";
import express from "express";
import cors from "cors";
import path from "node:path";
import fs from "node:fs";
import {
  createRateLimiter,
  createRoutes,
  createTokenMiddleware,
  type AuthenticatedRequest,
} from "./routes.js";
import "./db.js";

const app = express();
const port = Number(process.env.PORT ?? 3001);
const botToken = process.env.BOT_TOKEN;
const jwtSecret = process.env.JWT_SECRET;
const corsOrigin = process.env.CORS_ORIGIN ?? "http://localhost:5173";

if (!botToken) {
  throw new Error("BOT_TOKEN is required");
}
if (!jwtSecret || jwtSecret.length < 32) {
  throw new Error("JWT_SECRET must contain at least 32 characters");
}

app.use(cors({ origin: corsOrigin === "*" ? "*" : corsOrigin.split(",").map((origin) => origin.trim()) }));
app.use(express.json({ limit: "16kb" }));

const routes = createRoutes(botToken, jwtSecret);
const authMiddleware = createTokenMiddleware(jwtSecret);
const buyLimiter = createRateLimiter(10, 60_000);
const collectLimiter = createRateLimiter(10, 60_000);

app.post("/api/auth", (req, res) => routes.auth(req, res));
app.get("/api/city", authMiddleware, (req: AuthenticatedRequest, res) => routes.city(req, res));
app.post("/api/buy", authMiddleware, buyLimiter, (req: AuthenticatedRequest, res) => routes.buy(req, res));
app.post("/api/collect", authMiddleware, collectLimiter, (req: AuthenticatedRequest, res) => routes.collect(req, res));

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

const frontendDist = path.resolve(process.cwd(), "../frontend/dist");
if (fs.existsSync(frontendDist)) {
  app.use(express.static(frontendDist));
  app.use((req, res, next) => {
    if (req.method === "GET" && req.accepts("html") && !req.path.startsWith("/api/")) {
      res.sendFile(path.join(frontendDist, "index.html"));
      return;
    }
    next();
  });
}

app.use((req, res) => {
  res.status(404).json({ code: "NOT_FOUND", message: "Маршрут не найден" });
});

app.listen(port, "0.0.0.0", () => {
  console.log(`City & Business API listening on port ${port}`);
});
