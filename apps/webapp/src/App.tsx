import { useState } from "react";
import { Home } from "./pages/Home";
import { haptic } from "./lib/telegram";

type Tab = "home" | "tasks" | "gifts" | "profile";

export default function App() {
  const [tab, setTab] = useState<Tab>("home");

  return (
    <div className="app">
      <main className="app__content">
        {tab === "home" && <Home />}
        {tab === "tasks" && <Placeholder title="Задания" />}
        {tab === "gifts" && <Placeholder title="Подарки" />}
        {tab === "profile" && <Placeholder title="Профиль" />}
      </main>

      <nav className="nav">
        {([
          ["home", "Главная"],
          ["tasks", "Задания"],
          ["gifts", "Подарки"],
          ["profile", "Профиль"],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            className={`nav__tab${tab === key ? " is-active" : ""}`}
            onClick={() => { haptic.selection(); setTab(key); }}
          >
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}

function Placeholder({ title }: { title: string }) {
  return (
    <div className="hero">
      <h1>{title}</h1>
      <p className="lead">Скоро здесь появится этот раздел.</p>
    </div>
  );
}
