import crypto from "node:crypto";

export interface TelegramUser {
  id: number;
  username?: string;
  first_name?: string;
  last_name?: string;
}

export function verifyTelegramInitData(initData: string, botToken: string, maxAgeSeconds = 86400): TelegramUser {
  if (!initData || typeof initData !== "string") {
    throw new Error("INIT_DATA_REQUIRED");
  }

  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) {
    throw new Error("INVALID_INIT_DATA");
  }

  params.delete("hash");
  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

  const secretKey = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
  const calculatedHash = crypto
    .createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest("hex");

  if (
    calculatedHash.length !== hash.length ||
    !crypto.timingSafeEqual(Buffer.from(calculatedHash), Buffer.from(hash))
  ) {
    throw new Error("INVALID_INIT_DATA");
  }

  const authDate = Number(params.get("auth_date"));
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isSafeInteger(authDate) || authDate > now + 60 || now - authDate > maxAgeSeconds) {
    throw new Error("INIT_DATA_EXPIRED");
  }

  const userJson = params.get("user");
  if (!userJson) {
    throw new Error("USER_DATA_REQUIRED");
  }

  let user: TelegramUser;
  try {
    user = JSON.parse(userJson) as TelegramUser;
  } catch {
    throw new Error("INVALID_USER_DATA");
  }

  if (!Number.isSafeInteger(user.id) || user.id <= 0) {
    throw new Error("INVALID_USER_DATA");
  }
  return user;
}
