import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { db, type BusinessRow, type UserRow } from "./db.js";
import { verifyTelegramInitData } from "./auth.js";

export interface AuthenticatedRequest extends Request {
  telegramId?: number;
}

interface ApiError extends Error {
  status?: number;
  code?: string;
}

function apiError(status: number, code: string, message: string): ApiError {
  const error = new Error(message) as ApiError;
  error.status = status;
  error.code = code;
  return error;
}

export function createTokenMiddleware(jwtSecret: string) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const authorization = req.header("authorization");
    if (!authorization?.startsWith("Bearer ")) {
      res.status(401).json({ code: "UNAUTHORIZED", message: "Требуется авторизация" });
      return;
    }

    try {
      const payload = jwt.verify(authorization.slice(7), jwtSecret);
      if (typeof payload !== "object" || typeof payload.telegramId !== "number") {
        throw new Error("Invalid token payload");
      }
      req.telegramId = payload.telegramId;
      next();
    } catch {
      res.status(401).json({ code: "INVALID_TOKEN", message: "Недействительный или истёкший токен" });
    }
  };
}

export function createRateLimiter(limit: number, windowMs: number) {
  const requests = new Map<number, number[]>();
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.telegramId) {
      res.status(401).json({ code: "UNAUTHORIZED", message: "Требуется авторизация" });
      return;
    }

    const now = Date.now();
    const timestamps = (requests.get(req.telegramId) ?? []).filter((time) => now - time < windowMs);
    if (timestamps.length >= limit) {
      res.status(429).json({
        code: "RATE_LIMITED",
        message: "Слишком много запросов. Повторите попытку позже.",
      });
      return;
    }
    timestamps.push(now);
    requests.set(req.telegramId, timestamps);
    next();
  };
}

export function createRoutes(botToken: string, jwtSecret: string) {
  return {
    auth(req: Request, res: Response): void {
      try {
        const initData = req.body?.initData;
        if (typeof initData !== "string" || initData.length > 16_384) {
          throw apiError(400, "INVALID_INIT_DATA", "Некорректные данные Telegram");
        }

        const telegramUser = verifyTelegramInitData(initData, botToken);
        const now = Math.floor(Date.now() / 1000);
        const upsertUser = db.prepare(`
          INSERT INTO users (telegram_id, username, balance, last_collect_time)
          VALUES (?, ?, 100, ?)
          ON CONFLICT(telegram_id) DO UPDATE SET username = excluded.username
        `);
        upsertUser.run(telegramUser.id, telegramUser.username ?? null, now);

        const user = db.prepare(
          "SELECT telegram_id, username, balance, last_collect_time FROM users WHERE telegram_id = ?",
        ).get(telegramUser.id) as UserRow;
        const token = jwt.sign({ telegramId: user.telegram_id }, jwtSecret, { expiresIn: "7d" });

        res.json({ token, user: { telegramId: user.telegram_id, username: user.username, balance: user.balance } });
      } catch (error) {
        const apiErrorValue = error as ApiError;
        const message =
          apiErrorValue.code === "INIT_DATA_EXPIRED"
            ? "Данные Telegram устарели"
            : apiErrorValue.message === "INVALID_INIT_DATA"
              ? "Подпись Telegram не прошла проверку"
              : apiErrorValue.message ?? "Ошибка авторизации";
        res.status(apiErrorValue.status ?? 401).json({
          code: apiErrorValue.code ?? "AUTH_FAILED",
          message,
        });
      }
    },

    city(req: AuthenticatedRequest, res: Response): void {
      try {
        const telegramId = req.telegramId;
        if (!telegramId) throw apiError(401, "UNAUTHORIZED", "Требуется авторизация");

        const user = db.prepare(
          "SELECT telegram_id, username, balance, last_collect_time FROM users WHERE telegram_id = ?",
        ).get(telegramId) as UserRow | undefined;
        if (!user) throw apiError(404, "USER_NOT_FOUND", "Пользователь не найден");

        const businesses = db.prepare(`
          SELECT b.id, b.name, b.price, b.income_per_minute, b.owner_id, u.username AS owner_username
          FROM businesses b
          LEFT JOIN users u ON u.telegram_id = b.owner_id
          ORDER BY b.price ASC
        `).all() as BusinessRow[];

        res.json({
          balance: user.balance,
          businesses: businesses.map((business) => ({
            ...business,
            is_owned_by_me: business.owner_id === telegramId,
          })),
        });
      } catch (error) {
        sendError(res, error);
      }
    },

    buy(req: AuthenticatedRequest, res: Response): void {
      try {
        const telegramId = req.telegramId;
        if (!telegramId) throw apiError(401, "UNAUTHORIZED", "Требуется авторизация");
        const businessId = req.body?.business_id;
        if (!Number.isInteger(businessId) || businessId <= 0) {
          throw apiError(400, "INVALID_BUSINESS_ID", "business_id должен быть положительным целым числом");
        }

        const buyTransaction = db.transaction(() => {
          const business = db.prepare(
            "SELECT id, name, price, income_per_minute, owner_id FROM businesses WHERE id = ?",
          ).get(businessId) as BusinessRow | undefined;
          if (!business) throw apiError(404, "BUSINESS_NOT_FOUND", "Бизнес не найден");

          if (business.owner_id !== null) {
            if (business.owner_id === telegramId) {
              throw apiError(409, "ALREADY_OWNED", "Этот бизнес уже принадлежит вам");
            }
            throw apiError(409, "BUSINESS_OCCUPIED", "Этот бизнес уже куплен другим игроком");
          }

          const user = db.prepare(
            "SELECT telegram_id, username, balance, last_collect_time FROM users WHERE telegram_id = ?",
          ).get(telegramId) as UserRow | undefined;
          if (!user) throw apiError(404, "USER_NOT_FOUND", "Пользователь не найден");
          if (user.balance < business.price) {
            throw apiError(400, "NOT_ENOUGH_MONEY", "Недостаточно монет для покупки");
          }

          db.prepare("UPDATE users SET balance = balance - ? WHERE telegram_id = ?")
            .run(business.price, telegramId);
          db.prepare("UPDATE businesses SET owner_id = ? WHERE id = ?")
            .run(telegramId, businessId);
        });

        buyTransaction();
        res.json({
          balance: getUserBalance(telegramId),
          businesses: getBusinesses(telegramId),
        });
      } catch (error) {
        sendError(res, error);
      }
    },

    collect(req: AuthenticatedRequest, res: Response): void {
      try {
        const telegramId = req.telegramId;
        if (!telegramId) throw apiError(401, "UNAUTHORIZED", "Требуется авторизация");

        const collectTransaction = db.transaction(() => {
          const user = db.prepare(
            "SELECT telegram_id, username, balance, last_collect_time FROM users WHERE telegram_id = ?",
          ).get(telegramId) as UserRow | undefined;
          if (!user) throw apiError(404, "USER_NOT_FOUND", "Пользователь не найден");

          const now = Math.floor(Date.now() / 1000);
          const elapsedSeconds = Math.max(0, now - user.last_collect_time);
          const incomeRow = db.prepare(`
            SELECT COALESCE(SUM(income_per_minute), 0) AS income_per_minute
            FROM businesses
            WHERE owner_id = ?
          `).get(telegramId) as { income_per_minute: number };

          const income = Math.floor(
            (incomeRow.income_per_minute * elapsedSeconds) / 60,
          );
          db.prepare(`
            UPDATE users
            SET balance = balance + ?, last_collect_time = ?
            WHERE telegram_id = ?
          `).run(income, now, telegramId);

          return { income, now };
        });

        const result = collectTransaction();
        res.json({
          collected: result.income,
          balance: getUserBalance(telegramId),
          businesses: getBusinesses(telegramId),
        });
      } catch (error) {
        sendError(res, error);
      }
    },
  };
}

function getUserBalance(telegramId: number): number {
  const row = db.prepare("SELECT balance FROM users WHERE telegram_id = ?").get(telegramId) as
    | { balance: number }
    | undefined;
  return row?.balance ?? 0;
}

function getBusinesses(telegramId: number): Array<BusinessRow & { is_owned_by_me: boolean }> {
  const rows = db.prepare(`
    SELECT b.id, b.name, b.price, b.income_per_minute, b.owner_id, u.username AS owner_username
    FROM businesses b
    LEFT JOIN users u ON u.telegram_id = b.owner_id
    ORDER BY b.price ASC
  `).all() as BusinessRow[];
  return rows.map((business) => ({ ...business, is_owned_by_me: business.owner_id === telegramId }));
}

function sendError(res: Response, error: unknown): void {
  const apiErrorValue = error as ApiError;
  res.status(apiErrorValue.status ?? 500).json({
    code: apiErrorValue.code ?? "INTERNAL_ERROR",
    message: apiErrorValue.status ? apiErrorValue.message : "Внутренняя ошибка сервера",
  });
}
