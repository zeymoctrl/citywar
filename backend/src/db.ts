import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

export interface UserRow {
  telegram_id: number;
  username: string | null;
  balance: number;
  last_collect_time: number;
}

export interface BusinessRow {
  id: number;
  name: string;
  price: number;
  income_per_minute: number;
  owner_id: number | null;
  owner_username: string | null;
}

const databasePath = process.env.DATABASE_PATH ?? "./data/game.db";
const absoluteDatabasePath = path.resolve(databasePath);
fs.mkdirSync(path.dirname(absoluteDatabasePath), { recursive: true });

export const db = new Database(absoluteDatabasePath);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    telegram_id INTEGER PRIMARY KEY,
    username TEXT,
    balance INTEGER NOT NULL DEFAULT 100,
    last_collect_time INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS businesses (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    price INTEGER NOT NULL,
    income_per_minute INTEGER NOT NULL,
    owner_id INTEGER NULL REFERENCES users(telegram_id)
  );

  CREATE INDEX IF NOT EXISTS idx_businesses_owner_id ON businesses(owner_id);
`);

const seedBusinesses: Array<[number, string, number, number]> = [
  [1, "Кофейня", 50, 1],
  [2, "Мини-маркет", 150, 4],
  [3, "Пекарня", 400, 10],
  [4, "Автомойка", 900, 22],
  [5, "Ресторан", 2200, 50],
  [6, "Фитнес-клуб", 4500, 95],
  [7, "Отель", 7000, 145],
  [8, "Бизнес-центр", 10000, 200],
];

const insertBusiness = db.prepare(`
  INSERT OR IGNORE INTO businesses (id, name, price, income_per_minute, owner_id)
  VALUES (?, ?, ?, ?, NULL)
`);

const seedTransaction = db.transaction(() => {
  for (const business of seedBusinesses) {
    insertBusiness.run(...business);
  }
});
seedTransaction();
