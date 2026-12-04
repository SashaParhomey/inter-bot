import { createRoot } from "react-dom/client";
createRoot(document.getElementById("root")!).render(
  <div style={{ fontFamily: "system-ui", padding: 40 }}>
    <h1>INTER Admin</h1>
    <p>Scaffold. Routes to build: Закупы · Пользователи · Очередь выдачи · Акции · Экономика · Роли.</p>
    <p>Auth: same initData as webapp, but role check requires moderator or owner.</p>
  </div>,
);
