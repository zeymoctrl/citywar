import type { Business } from "../api";

interface BusinessCardProps {
  business: Business;
  balance: number;
  busy: boolean;
  onBuy: (businessId: number) => void;
}

export function BusinessCard({ business, balance, busy, onBuy }: BusinessCardProps) {
  const status = business.is_owned_by_me
    ? "Ваш"
    : business.owner_id !== null
      ? `Занят: ${business.owner_username || "игрок"}`
      : "Свободен";
  const canBuy = business.owner_id === null && balance >= business.price;

  return (
    <article className={`business-card ${business.is_owned_by_me ? "owned" : ""}`}>
      <div className="business-card__heading">
        <h2>{business.name}</h2>
        <span className={`status ${business.owner_id === null ? "status--free" : "status--busy"}`}>
          {status}
        </span>
      </div>
      <dl className="business-card__stats">
        <div>
          <dt>Цена</dt>
          <dd>{business.price.toLocaleString("ru-RU")} монет</dd>
        </div>
        <div>
          <dt>Доход</dt>
          <dd>{business.income_per_minute} монет/мин</dd>
        </div>
      </dl>
      {business.owner_id === null && (
        <button
          type="button"
          className="buy-button"
          disabled={!canBuy || busy}
          onClick={() => onBuy(business.id)}
        >
          {busy ? "Покупаем…" : canBuy ? "Купить" : "Недостаточно монет"}
        </button>
      )}
    </article>
  );
}
