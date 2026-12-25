import { useEffect, useRef, useState } from "react";
import { apiRequest, type CityResponse } from "./api";
import { BusinessCard } from "./components/BusinessCard";

interface TelegramWebApp {
  initData: string;
  ready: () => void;
  expand: () => void;
  colorScheme?: "light" | "dark";
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  MainButton?: {
    show: () => void;
  };
}

declare global {
  interface Window {
    Telegram?: {
      WebApp: TelegramWebApp;
    };
  }
}

interface AuthResponse {
  token: string;
  user: {
    telegramId: number;
    username: string | null;
    balance: number;
  };
}

export default function App() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem("city_business_token"));
  const [city, setCity] = useState<CityResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyBusinessId, setBusyBusinessId] = useState<number | null>(null);
  const [collecting, setCollecting] = useState(false);
  const [message, setMessage] = useState("");
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    const telegram = window.Telegram?.WebApp;
    telegram?.ready();
    telegram?.expand();
    telegram?.setHeaderColor?.("#17203a");
    telegram?.setBackgroundColor?.("#eef2f8");

    async function initialize(): Promise<void> {
      try {
        const initData = telegram?.initData;
        let sessionToken = localStorage.getItem("city_business_token");

        if (initData) {
          const auth = await apiRequest<AuthResponse>(
            "/api/auth",
            null,
            {
              method: "POST",
              body: JSON.stringify({ initData }),
            },
          );
          sessionToken = auth.token;
          localStorage.setItem("city_business_token", auth.token);
          setToken(auth.token);
        }
        if (!sessionToken) {
          throw new Error("Откройте приложение через Telegram Bot");
        }

        await collect(sessionToken);
        await loadCity(sessionToken);
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Не удалось войти");
      } finally {
        setLoading(false);
      }
    }

    void initialize();
  }, []);

  async function loadCity(sessionToken: string): Promise<void> {
    const response = await apiRequest<CityResponse>("/api/city", sessionToken);
    setCity(response);
  }

  async function collect(sessionToken: string): Promise<void> {
    await apiRequest<CityResponse & { collected: number }>("/api/collect", sessionToken, {
      method: "POST",
      body: "{}",
    });
  }

  async function handleCollect(): Promise<void> {
    if (!token) return;
    setCollecting(true);
    setMessage("");
    try {
      const response = await apiRequest<CityResponse & { collected: number }>("/api/collect", token, {
        method: "POST",
        body: "{}",
      });
      setCity({ balance: response.balance, businesses: response.businesses });
      setMessage(response.collected > 0 ? `Начислено ${response.collected} монет` : "Новых монет пока нет");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Не удалось собрать доход");
    } finally {
      setCollecting(false);
    }
  }

  async function handleBuy(businessId: number): Promise<void> {
    if (!token) return;
    setBusyBusinessId(businessId);
    setMessage("");
    try {
      const response = await apiRequest<CityResponse>("/api/buy", token, {
        method: "POST",
        body: JSON.stringify({ business_id: businessId }),
      });
      setCity(response);
      setMessage("Бизнес успешно куплен");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Не удалось купить бизнес");
    } finally {
      setBusyBusinessId(null);
    }
  }

  if (loading) {
    return (
      <main className="screen screen--center">
        <div className="loader" aria-label="Загрузка" />
        <p>Загружаем город…</p>
      </main>
    );
  }

  return (
    <main className="app">
      <header className="topbar">
        <div>
          <p className="eyebrow">Город</p>
          <h1>Бизнесы</h1>
        </div>
        <div className="balance" aria-label={`Баланс ${city?.balance ?? 0} монет`}>
          <span>Монеты</span>
          <strong>{city?.balance.toLocaleString("ru-RU") ?? "—"}</strong>
        </div>
      </header>

      {message && <div className="notice" role="status">{message}</div>}

      {city && (
        <>
          <button
            type="button"
            className="collect-button"
            onClick={() => void handleCollect()}
            disabled={collecting}
          >
            {collecting ? "Собираем…" : "Собрать пассивный доход"}
          </button>
          <section className="business-grid" aria-label="Список бизнесов">
            {city.businesses.map((business) => (
              <BusinessCard
                key={business.id}
                business={business}
                balance={city.balance}
                busy={busyBusinessId === business.id}
                onBuy={(businessId) => void handleBuy(businessId)}
              />
            ))}
          </section>
        </>
      )}
    </main>
  );
}
