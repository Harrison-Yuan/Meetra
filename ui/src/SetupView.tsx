import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api } from "./api";
import { fill, useI18n } from "./i18n";
import { ModelDownloadRow } from "./ModelDownloadRow";
import type { AppSettings, MediaPermissionStatus } from "./types";

const PANE_MICROPHONE = "com.apple.preference.security?Privacy_Microphone";
const PANE_SCREEN_RECORDING = "com.apple.preference.security?Privacy_ScreenCapture";

interface Props {
  settings: AppSettings;
  /// 来自 app_info；只有 macOS 才有屏幕录制授权这回事。
  platform?: string;
  /** 模型下载由 App 层发起，引导结束后进度仍在。 */
  modelDownload: { model: string; downloaded: number; total: number } | null;
  modelNote: string | null;
  onDownloadModel: (model: string) => void;
  onCancelModelDownload: (model: string) => void;
  onFinish: () => void;
}

/// 首次启动两步：授权 → 下载识别模型（可跳过，进入后在实时面板继续下载）。
/// 不配置 AI 也能记录逐字稿与免费翻译，所以 AI 不占步骤，只在页脚提一句。
export function SetupView({
  settings,
  platform,
  modelDownload,
  modelNote,
  onDownloadModel,
  onCancelModelDownload,
  onFinish,
}: Props) {
  const { t } = useI18n();
  const [permissions, setPermissions] = useState<MediaPermissionStatus | null>(
    null,
  );
  const [modelReady, setModelReady] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const refresh = async () => {
    try {
      const [next, models] = await Promise.all([
        api.mediaPermissions(),
        api.modelStatus(),
      ]);
      setPermissions(next);
      setModelReady(
        models.some((model) => model.id === settings.asrModel && model.ready),
      );
    } catch (reason) {
      setNote(String(reason));
    }
  };

  useEffect(() => {
    void refresh();
  }, [settings.asrModel]);

  useEffect(() => {
    let disposed = false;
    let stop: (() => void) | null = null;
    listen("model-ready", () => void refresh())
      .then((unlisten) => {
        if (disposed) unlisten();
        else stop = unlisten;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      stop?.();
    };
  }, [settings.asrModel]);

  const openPane = (pane: string) => {
    api.openPrivacySettings(pane).catch((reason) => setNote(String(reason)));
  };

  const requestScreen = async () => {
    setNote(null);
    try {
      const granted = await api.requestScreenPermission();
      setNote(
        granted ? t.setup.screenGranted : t.setup.screenDenied,
      );
      await refresh();
    } catch (reason) {
      setNote(String(reason));
    }
  };

  // 打开一次采集流，系统才会把会译加进麦克风白名单并弹授权框。
  const requestMic = async () => {
    setNote(null);
    try {
      await api.startMic();
      await api.stopMic();
      setNote(t.setup.micRequested);
      await refresh();
    } catch (reason) {
      await refresh();
      setNote(fill(t.setup.micDenied, { error: String(reason) }));
    }
  };

  const micOk = permissions?.microphone === "authorized";
  const screenOk = permissions?.screenRecording ?? false;
  // 只有 macOS 有「屏幕录制」授权与系统声音采集，其它平台不显示这一项，免得像是没授权。
  const isMac = platform === "macOS";
  const micLabels: Record<string, string> = {
    authorized: t.setup.statusAuthorized,
    denied: t.setup.statusDenied,
    restricted: t.setup.statusRestricted,
    "not-determined": t.setup.statusNotDetermined,
    unknown: t.setup.statusUnknown,
  };
  const micLabel = permissions
    ? (micLabels[permissions.microphone] ?? permissions.microphone)
    : t.common.detecting;
  const screenLabel = permissions
    ? screenOk
      ? t.setup.screenAuthorized
      : t.setup.screenDeniedShort
    : t.common.detecting;

  return (
    <div className="setup">
      <div className="window-drag" data-tauri-drag-region />
      <header className="setup-head">
        <img className="setup-mark" src="/meetra.svg" alt="Meetra" />
        <div>
          <h1>{t.setup.welcome}</h1>
          <p className="muted">{t.setup.body}</p>
        </div>
      </header>

      <div className="setup-steps">
        <section className="card setup-card">
          <h2>
            <span className="setup-index">1</span>
            {t.setup.step1}
          </h2>
          <div className="status-row">
            <span>{t.setup.micForSelf}</span>
            <span className={`pill ${micOk ? "green" : "warn"}`}>
              {micLabel}
            </span>
          </div>
          {isMac && (
            <div className="status-row">
              <span>{t.setup.screenForSystem}</span>
              <span className={`pill ${screenOk ? "green" : "warn"}`}>
                {screenLabel}
              </span>
            </div>
          )}
          <div className="button-row">
            {!micOk && (
              <button className="primary" onClick={() => void requestMic()}>
                {t.setup.requestMic}
              </button>
            )}
            {isMac && !screenOk && (
              <button
                className={micOk ? "primary" : "ghost"}
                onClick={() => void requestScreen()}
              >
                {t.setup.requestScreen}
              </button>
            )}
            <button
              className="ghost"
              onClick={() => openPane(PANE_MICROPHONE)}
            >
              {t.setup.openMicSettings}
            </button>
            {isMac && (
              <button
                className="ghost"
                onClick={() => openPane(PANE_SCREEN_RECORDING)}
              >
                {t.setup.openScreenSettings}
              </button>
            )}
            <button className="ghost" onClick={() => void refresh()}>
              {t.setup.redetect}
            </button>
          </div>
          {permissions && permissions.guidance.length > 0 && (
            <ol className="guide-list">
              {permissions.guidance.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          )}
          {!micOk && (
            <p className="hint">
              {isMac ? t.setup.micHintMac : t.setup.micHintOther}
            </p>
          )}
        </section>

        <section className="card setup-card">
          <h2>
            <span className="setup-index">2</span>
            {t.setup.step2}
          </h2>
          <p className="muted">{t.setup.modelBody}</p>
          <ModelDownloadRow
            model={settings.asrModel}
            downloading={modelDownload?.model === settings.asrModel}
            progress={
              modelDownload?.model === settings.asrModel ? modelDownload : null
            }
            note={modelNote}
            onDownload={onDownloadModel}
            onCancel={onCancelModelDownload}
          />
        </section>
      </div>

      <footer className="setup-foot">
        {note && <p className="hint">{note}</p>}
        <p className="hint">{t.setup.aiLater}</p>
        {!modelReady && (
          <p className="hint">{t.setup.continueDownload}</p>
        )}
        <div className="button-row centered">
          <button className="primary" onClick={onFinish}>
            {modelReady ? t.setup.start : t.setup.enterAnyway}
          </button>
        </div>
      </footer>
    </div>
  );
}
