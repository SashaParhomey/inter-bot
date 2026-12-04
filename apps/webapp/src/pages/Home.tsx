import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, ApiError } from "../lib/api";
import { haptic } from "../lib/telegram";
import { CaseReveal } from "../components/CaseReveal";

type Auth = {
  user: { balance: number; firstName?: string | null; isSubscribed: boolean };
  campaign: null | {
    title: string;
    description?: string | null;
    gift: { title: string; imageUrl?: string | null; remaining: number };
  };
};

type CaseResult = {
  prize: { kind: "points"; amount: number } | { kind: "gift"; title: string };
  newBalance: number;
};

export function Home() {
  const auth = useQuery<Auth>({
    queryKey: ["auth"],
    queryFn: () => api<Auth>("/auth/telegram", { method: "POST" }),
  });

  const [revealResult, setRevealResult] = useState<CaseResult | null>(null);
  const open = useMutation({
    mutationFn: () => api<CaseResult>("/case/open", { method: "POST" }),
    onSuccess: (r) => {
      haptic.impact("medium");
      setRevealResult(r);
    },
  });

  if (auth.isLoading) return <PageSkeleton />;
  if (auth.error) return <Problem text="Не удалось загрузить. Проверь соединение и попробуй снова." />;
  const { user, campaign } = auth.data!;

  if (revealResult) {
    const tiles = Array.from({ length: 24 }, (_, i) => ({
      label: i === 12 && revealResult.prize.kind === "points"
        ? `${revealResult.prize.amount} ✦`
        : ["10 ✦", "20 ✦", "30 ✦", "40 ✦", "50 ✦"][i % 5]!,
      emphasis: i === 12,
    }));
    return (
      <>
        <CaseReveal tiles={tiles} winningIndex={12} onDone={() => undefined} />
        <div className="hero" style={{ marginTop: 32 }}>
          <h2>Твой результат</h2>
          <p className="lead">
            {revealResult.prize.kind === "points"
              ? `+${revealResult.prize.amount} поинтов на баланс`
              : `Ты выиграл ${revealResult.prize.title}`}
          </p>
          <p className="balance">Баланс: {revealResult.newBalance} ✦</p>
        </div>
      </>
    );
  }

  return (
    <div className="hero">
      {campaign ? (
        <>
          <div className="campaign-card">
            {campaign.gift.imageUrl && <img src={campaign.gift.imageUrl} alt="" />}
            <h1>{campaign.gift.title}</h1>
            {campaign.description && <p className="lead">{campaign.description}</p>}
            <small>осталось {campaign.gift.remaining}</small>
          </div>

          {!user.isSubscribed ? (
            <CtaSubscribe />
          ) : (
            <>
              <button
                className="cta"
                disabled={open.isPending}
                onClick={() => { haptic.impact("light"); open.mutate(); }}
              >
                {open.isPending ? "Открываем…" : "Открыть кейс"}
              </button>
              {open.isError && (
                <p className="lead" role="alert">Не получилось открыть кейс. Попробуй ещё раз.</p>
              )}
            </>
          )}
        </>
      ) : (
        <div className="empty">
          <h1>Привет{user.firstName ? `, ${user.firstName}` : ""}</h1>
          <p className="lead">Здесь появятся подарки от INTER.</p>
          <p className="balance">Баланс: {user.balance} ✦</p>
        </div>
      )}
    </div>
  );
}

function CtaSubscribe() {
  const qc = useQueryClient();
  const check = useMutation({
    mutationFn: () => api<{ isSubscribed: boolean }>("/subscription/check", { method: "POST" }),
    onSuccess: (r) => {
      haptic.notify(r.isSubscribed ? "success" : "warning");
      // A subscription flips the CTA to "open case" and updates the balance.
      if (r.isSubscribed) void qc.invalidateQueries({ queryKey: ["auth"] });
    },
    onError: () => haptic.notify("error"),
  });

  // Telegram being unavailable is retryable and loses no progress (TZ §3).
  const retryable = check.error instanceof ApiError && check.error.code === "subscription_check_failed";

  return (
    <div className="cta-stack">
      <a className="cta" href={`https://t.me/HouseIntera`} target="_blank" rel="noreferrer">
        Перейти в канал
      </a>
      <button
        className="cta cta--ghost"
        disabled={check.isPending}
        onClick={() => { haptic.impact("light"); check.mutate(); }}
      >
        {check.isPending ? "Проверяем…" : "Проверить подписку"}
      </button>
      {check.data && !check.data.isSubscribed && (
        <p className="lead" role="status">Подписка не найдена. Подпишись на канал и проверь снова.</p>
      )}
      {retryable && (
        <p className="lead" role="alert">Не удалось проверить подписку. Попробуй ещё раз через минуту.</p>
      )}
    </div>
  );
}

function PageSkeleton() {
  return (
    <div className="hero">
      <div className="skeleton skeleton--image" />
      <div className="skeleton skeleton--line" style={{ width: "70%" }} />
      <div className="skeleton skeleton--line" style={{ width: "40%" }} />
    </div>
  );
}

function Problem({ text }: { text: string }) {
  return <div className="hero"><p className="lead">{text}</p></div>;
}
