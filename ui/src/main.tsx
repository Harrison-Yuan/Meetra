import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import { I18nProvider } from "./i18n";
import { SubtitleView } from "./SubtitleView";
import "./styles.css";
import "./design-system.css";

// 同一个前端入口服务两个窗口：`?window=subtitle` 是悬浮字幕，其余是主窗口。
const subtitleWindow =
  new URLSearchParams(window.location.search).get("window") === "subtitle";
if (subtitleWindow) document.body.classList.add("subtitle-window");

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <I18nProvider>
      {subtitleWindow ? <SubtitleView /> : <App />}
    </I18nProvider>
  </React.StrictMode>,
);
