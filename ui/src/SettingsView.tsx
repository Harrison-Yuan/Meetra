import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  Info,
  Mic2,
  NotebookText,
  SlidersHorizontal,
  type LucideIcon,
} from "lucide-react";
import { check as checkUpdater } from "@tauri-apps/plugin-updater";
import type { Update } from "@tauri-apps/plugin-updater";
import { api } from "./api";
import { fill, UI_LANGUAGE_OPTIONS, useI18n } from "./i18n";
import type { Copy } from "./i18n/zh";
import { ModelDownloadRow, formatBytes } from "./ModelDownloadRow";
import type {
  AiProvider,
  AppInfo,
  AppSettings,
  AudioDevices,
  DataDirStatus,
  DataUsage,
  GlossaryTerm,
  HotkeyStatus,
  MediaPermissionStatus,
  MicUsage,
  MigrateProgress,
  ModelFileStatus,
  ModelProgressPayload,
  NoteTemplate,
  PairingCode,
  ProviderPreset,
  SyncPreset,
  SyncSecretStatus,
  SyncSettings,
  SyncStatusInfo,
  SyncSummary,
  UpdateCheck,
  VirtualMicInfo,
  VoiceCloneKeyStatus,
  VoiceCloneProvider,
  VoiceCloneSettings,
  VoiceProfileInfo,
} from "./types";

interface Props {
  settings: AppSettings;
  presets: ProviderPreset[];
  templates: NoteTemplate[];
  providerDraft: AiProvider | null;
  keyInput: string;
  hasKey: boolean;
  models: string[];
  /** 模型下载由 App 层统一发起：切标签、切页面都不会打断进度。 */
  modelDownload: ModelProgressPayload | null;
  modelNotes: Record<string, string>;
  onDownloadModel: (model: string) => void;
  onDownloadModels: (models: string[]) => void;
  onCancelModelDownload: (model: string) => void;
  busy: string | null;
  message: string | null;
  error: string | null;
  info: AppInfo | null;
  micOn: boolean;
  micLevel: number;
  micError: string | null;
  systemAudioOn: boolean;
  systemAudioLevel: number;
  systemAudioError: string | null;
  onChange: (patch: Partial<AppSettings>) => void;
  onSelectProvider: (provider: AiProvider) => void;
  onProviderChange: (patch: Partial<AiProvider>) => void;
  onPresetChange: (presetId: string) => void;
  onKeyInput: (value: string) => void;
  onSaveKey: () => void;
  onDeleteKey: () => void;
  onCheck: () => void;
  onFetchModels: () => void;
  /** 自动保存状态：改动即保存，不再有保存按钮。 */
  saveState: "idle" | "saving" | "saved";
  onOpenDataDir: () => void;
  /** 数据目录的状态与迁移都在 App 层，切标签也不会打断复制。 */
  dataDir: DataDirStatus | null;
  dataBusy: string | null;
  dataMigration: MigrateProgress | null;
  dataNote: string | null;
  dataError: string | null;
  onPickDataDir: () => void;
  onApplyDataDir: (path: string | null) => void;
  onCancelDataMigration: () => void;
  onRestartApp: () => void;
  onToggleMic: () => void;
  onToggleSystemAudio: () => void;
  onNewProvider: () => void;
  onDuplicateTemplate: (id: string) => void;
  onDeleteTemplate: (id: string) => void;
  onSaveTemplate: (template: NoteTemplate) => void;
  glossary: GlossaryTerm[];
  onSaveGlossaryTerm: (term: GlossaryTerm) => void;
  onDeleteGlossaryTerm: (term: string) => void;
  devices: AudioDevices | null;
  micInfo: VirtualMicInfo | null;
  previousInput: string | null;
  onRefreshDevices: () => void;
  onOpenVirtualMicDownload: () => void;
  onRouteToVirtualMic: () => void;
  onRestoreInput: () => void;
  onToggleSpeak: (enabled: boolean) => void;
}

type SettingsTab = "general" | "notes" | "devices" | "about";

const SETTINGS_TABS: Array<{ id: SettingsTab; icon: LucideIcon }> = [
  { id: "general", icon: SlidersHorizontal },
  { id: "notes", icon: NotebookText },
  { id: "devices", icon: Mic2 },
  { id: "about", icon: Info },
];

export function SettingsView(props: Props) {
  const { t } = useI18n();
  const { settings, providerDraft, presets } = props;
  const preset = presets.find((item) => item.id === providerDraft?.preset);
  const modelOptions =
    props.models.length > 0 ? props.models : (preset?.models ?? []);
  const tabLabels: Record<SettingsTab, string> = {
    general: t.settings.tabGeneral,
    notes: t.settings.tabNotes,
    devices: t.settings.tabDevices,
    about: t.settings.tabAbout,
  };
  // 日常项、低频项分开，避免四十个开关一次铺在眼前。
  const [tab, setTab] = useState<SettingsTab>("general");

  // 离开「设备与权限」就停掉试听：看不到电平却还在采集，会让人以为设置没生效。
  useEffect(() => {
    if (tab === "devices") return;
    if (props.micOn) props.onToggleMic();
    if (props.systemAudioOn) props.onToggleSystemAudio();
  }, [tab, props.micOn, props.systemAudioOn, props.onToggleMic, props.onToggleSystemAudio]);

  return (
    <div className="settings">
      <header className="page-head">
        <div>
          <h1>
            <SlidersHorizontal size={20} />
            {t.settings.title}
          </h1>
          <p className="muted">{t.settings.subtitle}</p>
        </div>
        <span className={`save-state ${props.saveState}`}>
          {props.saveState === "saving"
            ? t.common.saving
            : props.saveState === "saved"
              ? t.common.saved
              : t.common.autoSave}
        </span>
      </header>

      <nav
        className="settings-tabs"
        role="tablist"
        aria-label={t.settings.tabAria}
      >
        {SETTINGS_TABS.map(({ id, icon: Icon }) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            className={`settings-tab ${tab === id ? "active" : ""}`}
            onClick={() => setTab(id)}
          >
            <Icon size={14} />
            {tabLabels[id]}
          </button>
        ))}
      </nav>

      {props.error && <div className="banner error">{props.error}</div>}
      {props.message && <div className="banner ok">{props.message}</div>}

      <div className="settings-grid">
        {tab === "general" && (
        <>
        <section className="card">
          <h2>{t.settings.languageTitle}</h2>
          <p className="muted">{t.settings.languageHint}</p>
          <Field label={t.settings.languageTitle}>
            <select
              value={
                UI_LANGUAGE_OPTIONS.some(
                  (option) => option.code === settings.uiLanguage,
                )
                  ? settings.uiLanguage
                  : "auto"
              }
              onChange={(event) =>
                props.onChange({ uiLanguage: event.target.value })
              }
            >
              {UI_LANGUAGE_OPTIONS.map((option) => (
                <option key={option.code} value={option.code}>
                  {option.code === "auto"
                    ? t.settings.followSystem
                    : option.label}
                </option>
              ))}
            </select>
          </Field>
        </section>

        <section className="card">
          <h2>{t.settings.translationTitle}</h2>
          <p className="muted">{t.settings.translationBody}</p>

          <Field label={t.settings.translationSource}>
            <select
              value={settings.machineTranslator}
              onChange={(event) =>
                props.onChange({ machineTranslator: event.target.value })
              }
            >
              <option value="auto">{t.settings.sourceAuto}</option>
              <option value="ai">{t.settings.sourceAi}</option>
              <option value="transmart">{t.settings.sourceTransmart}</option>
              <option value="volcengine">{t.settings.sourceVolcengine}</option>
              <option value="google">{t.settings.sourceGoogle}</option>
              <option value="yandex">{t.settings.sourceYandex}</option>
              <option value="bing">{t.settings.sourceBing}</option>
            </select>
          </Field>

          <p className="hint">{t.settings.freeHint}</p>
        </section>

        <section className="card">
          <h2>{t.settings.meetingRecognition}</h2>

          <Field label={t.settings.speakerDisplay}>
            <select
              value={settings.speakerDisplay}
              onChange={(event) =>
                props.onChange({
                  speakerDisplay: event.target
                    .value as AppSettings["speakerDisplay"],
                })
              }
            >
              <option value="Name">{t.settings.speakerDisplayName}</option>
              <option value="NameWithNumber">
                {t.settings.speakerDisplayNameNumber}
              </option>
              <option value="NumberOnly">
                {t.settings.speakerDisplayNumber}
              </option>
            </select>
          </Field>

          <Toggle
            label={t.settings.speakerVoices}
            hint={t.settings.speakerVoicesHint}
            checked={settings.speakerVoices}
            onChange={(value) => props.onChange({ speakerVoices: value })}
          />

          <Toggle
            label={t.settings.roomMode}
            hint={t.settings.roomModeHint}
            checked={settings.meetingMode === "Room"}
            onChange={(value) =>
              props.onChange({ meetingMode: value ? "Room" : "Online" })
            }
          />

          <Toggle
            label={t.settings.glossaryOn}
            hint={t.settings.glossaryOnHint}
            checked={settings.glossaryOn}
            onChange={(value) => props.onChange({ glossaryOn: value })}
          />

          <Toggle
            label={t.settings.listenMic}
            hint={t.settings.listenMicHint}
            checked={settings.listenMic}
            onChange={(value) => props.onChange({ listenMic: value })}
          />

          <Toggle
            label={t.settings.keepAudio}
            hint={t.settings.keepAudioHint}
            checked={settings.keepAudio}
            onChange={(value) => props.onChange({ keepAudio: value })}
          />

          <Field label={t.settings.retention}>
            <input
              type="number"
              min={0}
              max={3650}
              value={settings.audioRetentionDays}
              onChange={(event) =>
                props.onChange({
                  audioRetentionDays: Number(event.target.value) || 0,
                })
              }
            />
            <p className="hint">{t.settings.retentionHint}</p>
          </Field>
        </section>

        <VoiceLibraryCard />

        <section className="card">
          <h2>{t.settings.autoEnd}</h2>

          <Toggle
            label={t.settings.followMeetingApps}
            hint={t.settings.followMeetingAppsHint}
            checked={settings.followMeetingApps}
            onChange={(value) => props.onChange({ followMeetingApps: value })}
          />

          <Field label={t.settings.silenceAfter}>
            <select
              value={String(settings.silenceMinutes)}
              onChange={(event) =>
                props.onChange({ silenceMinutes: Number(event.target.value) })
              }
            >
              {[5, 10, 15, 30].map((minutes) => (
                <option key={minutes} value={minutes}>
                  {fill(t.settings.minutes, { minutes })}
                </option>
              ))}
            </select>
          </Field>

          <Field label={t.settings.silenceAction}>
            <select
              value={settings.silenceEnd}
              onChange={(event) =>
                props.onChange({ silenceEnd: event.target.value })
              }
            >
              <option value="Prompt">{t.settings.silencePrompt}</option>
              <option value="End">{t.settings.silenceEndNow}</option>
              <option value="Off">{t.settings.silenceOff}</option>
            </select>
            <p className="hint">{t.settings.silenceHint}</p>
          </Field>

          <Toggle
            label={t.settings.meetingDetectPrompt}
            hint={t.settings.meetingDetectPromptHint}
            checked={settings.meetingDetectPrompt}
            onChange={(value) => props.onChange({ meetingDetectPrompt: value })}
          />
        </section>

        <LocalModelsCard
          settings={settings}
          onChange={props.onChange}
          modelDownload={props.modelDownload}
          modelNotes={props.modelNotes}
          onDownloadModel={props.onDownloadModel}
          onDownloadModels={props.onDownloadModels}
          onCancelModelDownload={props.onCancelModelDownload}
        />
        </>
        )}

        {tab === "general" && (
          <section className="card">
            <h2>{t.settings.startup}</h2>
            <LaunchAtLoginRow settings={settings} onChange={props.onChange} />
          </section>
        )}
        {tab === "general" && (
          <SubtitleCard settings={settings} onChange={props.onChange} />
        )}

        {tab === "general" && <StorageCard {...props} />}

        {tab === "devices" && (
          <HotkeyCard platform={props.info?.platform ?? ""} />
        )}

        {tab === "devices" && (
          <PermissionCard platform={props.info?.platform ?? ""} />
        )}

        {tab === "notes" && (
        <section className="card">
          <h2>{t.settings.templateTitle}</h2>
          <Field label={t.settings.defaultTemplate}>
            <select
              value={settings.defaultTemplateId}
              onChange={(event) =>
                props.onChange({ defaultTemplateId: event.target.value })
              }
            >
              {props.templates.map((template) => (
                <option key={template.id} value={template.id}>
                  {template.category} · {template.name}
                </option>
              ))}
            </select>
          </Field>
          <p className="hint">{t.settings.defaultTemplateHint}</p>

          <Toggle
            label={t.settings.liveNotes}
            hint={t.settings.liveNotesHint}
            checked={settings.liveNotes}
            onChange={(value) => props.onChange({ liveNotes: value })}
          />

          <div className="template-list">
            {props.templates
              .filter((template) => !template.builtIn)
              .map((template) => (
                <TemplateRow
                  key={template.id}
                  template={template}
                  onSave={props.onSaveTemplate}
                  onDelete={props.onDeleteTemplate}
                />
              ))}
            {props.templates.every((template) => template.builtIn) && (
              <p className="muted">{t.settings.noCustomTemplates}</p>
            )}
          </div>

          <div className="button-row">
            <button
              className="ghost"
              onClick={() =>
                props.onDuplicateTemplate(settings.defaultTemplateId)
              }
            >
              {t.settings.duplicateTemplate}
            </button>
          </div>
          <p className="hint">{t.settings.customTemplateHint}</p>
        </section>
        )}

        {tab === "general" && (
        <section className="card">
          <h2>{t.settings.glossaryTitle}</h2>
          <p className="muted">{t.settings.glossaryBody}</p>
          <GlossaryEditor
            glossary={props.glossary}
            onSave={props.onSaveGlossaryTerm}
            onDelete={props.onDeleteGlossaryTerm}
          />
        </section>
        )}

        {tab === "notes" && (
        <section className="card ai-card">
          <div className="card-head">
            <h2>{t.settings.aiTitle}</h2>
            <span className={`pill ${props.hasKey ? "green" : ""}`}>
              {props.hasKey ? t.settings.keyInKeychain : t.settings.noKey}
            </span>
          </div>

          <div className="provider-row">
            {settings.providers.map((provider) => (
              <button
                key={provider.id}
                className={`provider-chip ${
                  provider.id === providerDraft?.id ? "selected" : ""
                }`}
                onClick={() => props.onSelectProvider(provider)}
              >
                {provider.name || provider.preset}
              </button>
            ))}
            <button className="provider-chip add" onClick={props.onNewProvider}>
              {t.settings.newProvider}
            </button>
          </div>

          {providerDraft ? (
            <>
              <Field label={t.settings.platform}>
                <select
                  value={providerDraft.preset}
                  onChange={(event) => props.onPresetChange(event.target.value)}
                >
                  {presets.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label={t.settings.name}>
                <input
                  value={providerDraft.name}
                  onChange={(event) =>
                    props.onProviderChange({ name: event.target.value })
                  }
                  placeholder={t.settings.namePlaceholder}
                />
              </Field>

              <Field label="Base URL">
                <input
                  value={providerDraft.baseUrl}
                  onChange={(event) =>
                    props.onProviderChange({ baseUrl: event.target.value })
                  }
                  placeholder={preset?.baseUrl || "https://example.com/v1"}
                  spellCheck={false}
                />
              </Field>

              <Field label={t.settings.model}>
                <input
                  value={providerDraft.model}
                  onChange={(event) =>
                    props.onProviderChange({ model: event.target.value })
                  }
                  list="huiyi-models"
                  placeholder={modelOptions[0] ?? t.settings.modelPlaceholder}
                  spellCheck={false}
                />
                <datalist id="huiyi-models">
                  {modelOptions.map((model) => (
                    <option key={model} value={model} />
                  ))}
                </datalist>
              </Field>

              <Field label={t.settings.apiKey}>
                <input
                  type="password"
                  value={props.keyInput}
                  onChange={(event) => props.onKeyInput(event.target.value)}
                  placeholder={
                    props.hasKey
                      ? t.settings.keySavedPlaceholder
                      : t.settings.keyPlaceholder
                  }
                  spellCheck={false}
                />
              </Field>

              {preset?.hint && <p className="hint">{preset.hint}</p>}
              {preset?.keyUrl && (
                <p className="hint mono">
                  {fill(t.settings.getKey, { url: preset.keyUrl })}
                </p>
              )}

              <div className="button-row">
                <button
                  className="primary"
                  onClick={props.onSaveKey}
                  disabled={!!props.busy}
                >
                  {t.settings.saveKey}
                </button>
                <button
                  className="ghost"
                  onClick={props.onDeleteKey}
                  disabled={!!props.busy || !props.hasKey}
                >
                  {t.settings.deleteKey}
                </button>
                <button
                  className="ghost"
                  onClick={props.onCheck}
                  disabled={!!props.busy}
                >
                  {t.settings.check}
                </button>
                <button
                  className="ghost"
                  onClick={props.onFetchModels}
                  disabled={!!props.busy}
                >
                  {t.settings.fetchModels}
                </button>
              </div>
              {props.busy && <p className="hint">{props.busy}</p>}
            </>
          ) : (
            <p className="muted">{t.settings.noProviderYet}</p>
          )}
        </section>
        )}

        {tab === "devices" && (
          <InputCheckCard
            micOn={props.micOn}
            micLevel={props.micLevel}
            micError={props.micError}
            onToggleMic={props.onToggleMic}
            systemAudioOn={props.systemAudioOn}
            systemAudioLevel={props.systemAudioLevel}
            systemAudioError={props.systemAudioError}
            onToggleSystemAudio={props.onToggleSystemAudio}
          />
        )}

        {tab === "devices" && (
        <section className="card">
          <h2>{t.settings.virtualMicTitle}</h2>
          <p className="muted">{t.settings.virtualMicBody}</p>
          <dl className="info-list">
            <dt>{t.settings.installStatus}</dt>
            <dd>
              {props.micInfo?.installed
                ? t.settings.installed
                : t.settings.notDetected}
            </dd>
            <dt>{t.settings.virtualMic}</dt>
            <dd>{props.devices?.virtualMic ?? t.settings.notDetected}</dd>
            <dt>{t.settings.defaultInput}</dt>
            <dd>{props.devices?.defaultInput ?? "—"}</dd>
            <dt>{t.settings.switchTool}</dt>
            <dd>
              {props.micInfo?.switchTool
                ? t.settings.switchToolOk
                : t.settings.switchToolMissing}
            </dd>
            {props.micInfo?.driverPath && (
              <>
                <dt>{t.settings.driverPath}</dt>
                <dd className="mono">{props.micInfo.driverPath}</dd>
              </>
            )}
            {props.micInfo?.sha256 && (
              <>
                <dt>{t.settings.driverSha}</dt>
                <dd className="mono">{props.micInfo.sha256}</dd>
              </>
            )}
          </dl>

          <Toggle
            label={t.settings.speakToggle}
            hint={t.settings.speakToggleHint}
            checked={settings.speakEnabled}
            onChange={props.onToggleSpeak}
          />

          <div className="button-row">
            <button className="ghost" onClick={props.onRefreshDevices}>
              {t.settings.redetect}
            </button>
            <button className="ghost" onClick={props.onOpenVirtualMicDownload}>
              {t.settings.openBlackhole}
            </button>
            <button
              className="primary"
              onClick={props.onRouteToVirtualMic}
              disabled={
                !props.devices?.virtualMic || !props.micInfo?.switchTool
              }
            >
              {t.settings.switchDefaultInput}
            </button>
            {props.previousInput && (
              <button className="ghost" onClick={props.onRestoreInput}>
                {fill(t.settings.restoreTo, { name: props.previousInput })}
              </button>
            )}
          </div>

          {!props.micInfo?.installed && (
            <>
              <p className="hint">{t.settings.installBlackholeHint}</p>
              <ol className="guide-list">
                <li>{t.settings.blackholeStep1}</li>
                <li>{t.settings.blackholeStep2}</li>
                <li>{t.settings.blackholeStep3}</li>
                <li>{t.settings.blackholeStep4}</li>
              </ol>
            </>
          )}
          {props.micInfo?.installed && !props.micInfo.switchTool && (
            <p className="hint">{t.settings.switchToolHint}</p>
          )}
        </section>
        )}

        {tab === "about" && (
          <section className="card">
            <VoiceCloneCard />
          </section>
        )}

        {tab === "about" && (
          <section className="card">
            <UpdateCard version={props.info?.version ?? null} />
          </section>
        )}

        {tab === "about" && (
          <section className="card">
            <h2>{t.settings.about}</h2>
            <dl className="info-list">
              <dt>{t.settings.platformInfo}</dt>
              <dd>{props.info?.platform ?? "—"}</dd>
              <dt>{t.settings.kernelVersion}</dt>
              <dd>{props.info?.version ?? "—"}</dd>
              <dt>{t.settings.modelsDir}</dt>
              <dd className="mono">{props.info?.modelsDir ?? "—"}</dd>
              <dt>{t.settings.systemAudioInfo}</dt>
              <dd>{props.info?.systemAudio ?? "—"}</dd>
            </dl>
            <button className="ghost" onClick={props.onOpenDataDir}>
              {t.settings.openDataDir}
            </button>
          </section>
        )}
      </div>
    </div>
  );
}

function PairingCard() {
  const { t } = useI18n();
  const [includeSync, setIncludeSync] = useState(true);
  const [includeAi, setIncludeAi] = useState(true);
  const [pinInput, setPinInput] = useState("");
  const [generated, setGenerated] = useState<PairingCode | null>(null);
  const [importCode, setImportCode] = useState("");
  const [importPin, setImportPin] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const generate = async () => {
    setBusy(t.settings.generatingCode);
    setError(null);
    setMessage(null);
    try {
      const code = await api.pairingCodes(
        includeSync,
        includeAi,
        pinInput.trim() || null,
      );
      setGenerated(code);
      setMessage(t.settings.codeGenerated);
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(null);
    }
  };

  const copyCode = async () => {
    if (!generated) return;
    try {
      await navigator.clipboard.writeText(generated.code);
      setMessage(t.settings.codeCopied);
    } catch {
      setError(t.settings.copyFailed);
    }
  };

  const runImport = async () => {
    setBusy(t.settings.importingConfig);
    setError(null);
    setMessage(null);
    try {
      const applied = await api.pairingImport(importCode, importPin);
      const parts: string[] = [];
      if (applied.syncApplied) parts.push(t.settings.syncPart);
      if (applied.aiApplied) parts.push(t.settings.aiPart);
      setMessage(fill(t.settings.importedParts, { parts: parts.join(", ") }));
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div className="card-head">
        <h2>{t.settings.pairingTitle}</h2>
        <span className="pill">{t.settings.pairingPill}</span>
      </div>
      <p className="muted">{t.settings.pairingBody}</p>

      <Toggle
        label={t.settings.includeSync}
        hint={t.settings.includeSyncHint}
        checked={includeSync}
        onChange={setIncludeSync}
      />
      <Toggle
        label={t.settings.includeAi}
        hint={t.settings.includeAiHint}
        checked={includeAi}
        onChange={setIncludeAi}
      />

      <Field label={t.settings.pairingPin}>
        <input
          value={pinInput}
          onChange={(event) => setPinInput(event.target.value)}
          placeholder={t.settings.pairingPinPlaceholder}
          spellCheck={false}
        />
      </Field>
      <div className="button-row">
        <button
          className="primary"
          onClick={() => void generate()}
          disabled={!!busy || (!includeSync && !includeAi)}
        >
          {t.settings.generateCode}
        </button>
      </div>

      {generated && (
        <>
          <p className="hint">
            {fill(t.settings.pinLabel, { pin: generated.pin })}
          </p>
          <div
            className="pairing-qr"
            // 二维码 SVG 由后端生成，只包含配对码文本。
            dangerouslySetInnerHTML={{ __html: generated.qrSvg }}
          />
          <textarea
            className="pairing-code"
            readOnly
            value={generated.code}
            onFocus={(event) => event.target.select()}
          />
          <div className="button-row">
            <button className="ghost" onClick={() => void copyCode()}>
              {t.settings.copyCode}
            </button>
          </div>
        </>
      )}

      <Field label={t.settings.pasteCode}>
        <textarea
          className="pairing-code"
          value={importCode}
          onChange={(event) => setImportCode(event.target.value)}
          placeholder={t.settings.pasteCodePlaceholder}
          spellCheck={false}
        />
      </Field>
      <Field label={t.settings.importPin}>
        <input
          type="password"
          value={importPin}
          onChange={(event) => setImportPin(event.target.value)}
          placeholder={t.settings.importPinPlaceholder}
          spellCheck={false}
        />
      </Field>
      <div className="button-row">
        <button
          className="primary"
          onClick={() => void runImport()}
          disabled={!!busy || !importCode.trim() || importPin.trim().length < 4}
        >
          {t.settings.importConfig}
        </button>
      </div>

      {busy && <p className="hint">{busy}</p>}
      {message && <p className="hint">{message}</p>}
      {error && <p className="error-text">{error}</p>}
    </>
  );
}

function syncSummaryText(summary: SyncSummary, t: Copy): string {
  if (summary.skippedNotModified) return t.settings.syncSummarySkipped;
  const parts: string[] = [];
  if (summary.uploadedSessions)
    parts.push(fill(t.settings.syncSummaryUpload, { count: summary.uploadedSessions }));
  if (summary.downloadedSessions)
    parts.push(
      fill(t.settings.syncSummaryDownload, { count: summary.downloadedSessions }),
    );
  if (summary.deletedSessions)
    parts.push(fill(t.settings.syncSummaryDelete, { count: summary.deletedSessions }));
  if (summary.updatedMetadata) parts.push(t.settings.syncSummaryMeta);
  return parts.length > 0 ? parts.join(", ") : t.settings.syncSummaryNone;
}

function SyncCard() {
  const { t } = useI18n();
  const [presets, setPresets] = useState<SyncPreset[]>([]);
  const [settings, setSettings] = useState<SyncSettings | null>(null);
  const [secrets, setSecrets] = useState<SyncSecretStatus | null>(null);
  const [status, setStatus] = useState<SyncStatusInfo | null>(null);
  const [passwordInput, setPasswordInput] = useState("");
  const [passphraseInput, setPassphraseInput] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.all([
      api.syncPresets(),
      api.loadSyncSettings(),
      api.syncSecretStatus(),
      api.cloudSyncStatus(),
    ])
      .then(([presetList, syncSettings, secretStatus, syncStatus]) => {
        if (!alive) return;
        setPresets(presetList);
        setSettings(syncSettings);
        setSecrets(secretStatus);
        setStatus(syncStatus);
      })
      .catch((reason) => {
        if (alive) setError(String(reason));
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    listen<SyncStatusInfo>("sync-status", (event) => {
      setStatus(event.payload);
    })
      .then((stop) => {
        unlisten = stop;
      })
      .catch(() => undefined);
    return () => {
      unlisten?.();
    };
  }, []);

  if (!settings) {
    return (
      <>
        <h2>{t.settings.syncTitle}</h2>
        <p className="muted">{t.settings.readingSync}</p>
        {error && <p className="error-text">{error}</p>}
      </>
    );
  }

  const preset = presets.find((item) => item.id === settings.preset);
  const isS3 = preset?.kind === "S3";
  const running = status?.running ?? false;

  const saveSettings = async (next: SyncSettings) => {
    setBusy(t.settings.savingSync);
    setError(null);
    try {
      const saved = await api.saveSyncSettings(next);
      setSettings(saved);
      setMessage(t.settings.syncSaved);
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(null);
    }
  };

  const saveSecret = async (kind: "password" | "passphrase") => {
    const value = kind === "password" ? passwordInput : passphraseInput;
    if (!value.trim()) return;
    setBusy(t.settings.savingSecret);
    setError(null);
    try {
      await api.saveSyncSecret(kind, value.trim());
      setSecrets(await api.syncSecretStatus());
      if (kind === "password") setPasswordInput("");
      else setPassphraseInput("");
      setMessage(t.settings.secretSaved);
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(null);
    }
  };

  const deleteSecret = async (kind: "password" | "passphrase") => {
    setBusy(t.settings.deletingSecret);
    setError(null);
    try {
      await api.deleteSyncSecret(kind);
      setSecrets(await api.syncSecretStatus());
      setMessage(t.settings.secretDeleted);
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(null);
    }
  };

  const testConnection = async () => {
    setBusy(t.settings.connectingRemote);
    setError(null);
    setMessage(null);
    try {
      await api.testSyncConnection(settings);
      setMessage(t.settings.connectionOk);
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(null);
    }
  };

  const syncNow = async () => {
    setBusy(t.settings.syncing);
    setError(null);
    setMessage(null);
    try {
      const summary = await api.syncNow();
      setMessage(fill(t.settings.syncDone, { summary: syncSummaryText(summary, t) }));
      setStatus(await api.cloudSyncStatus());
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div className="card-head">
        <h2>{t.settings.syncTitle}</h2>
        <span className={`pill ${settings.enabled ? "green" : ""}`}>
          {settings.enabled
            ? running
              ? t.settings.syncRunning
              : t.settings.syncOn
            : t.settings.syncOff}
        </span>
      </div>
      <p className="muted">{t.settings.syncBody}</p>

      <Toggle
        label={t.settings.syncEnabled}
        hint={t.settings.syncEnabledHint}
        checked={settings.enabled}
        onChange={(value) => setSettings({ ...settings, enabled: value })}
      />

      <Field label={t.settings.platform}>
        <select
          value={settings.preset}
          onChange={(event) => {
            const next = presets.find((item) => item.id === event.target.value);
            if (!next) return;
            setSettings({
              ...settings,
              preset: next.id,
              serverUrl: next.defaultEndpoint || settings.serverUrl,
              region: next.defaultRegion,
              pathStyle: next.defaultPathStyle,
            });
          }}
        >
          {presets.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </Field>

      <Field label={isS3 ? "Endpoint" : t.settings.webdavUrl}>
        <input
          value={settings.serverUrl}
          onChange={(event) =>
            setSettings({ ...settings, serverUrl: event.target.value })
          }
          placeholder={
            isS3
              ? "https://oss-cn-hangzhou.aliyuncs.com"
              : "https://dav.example.com/dav"
          }
          spellCheck={false}
        />
      </Field>

      <Field label={t.settings.remoteFolder}>
        <input
          value={settings.remoteFolder}
          onChange={(event) =>
            setSettings({ ...settings, remoteFolder: event.target.value })
          }
          placeholder="HuiYiSync"
          spellCheck={false}
        />
      </Field>

      {isS3 && (
        <>
          <Field label="Bucket">
            <input
              value={settings.bucket}
              onChange={(event) =>
                setSettings({ ...settings, bucket: event.target.value })
              }
              placeholder="my-bucket"
              spellCheck={false}
            />
          </Field>
          <Field label={t.settings.region}>
            <input
              value={settings.region}
              onChange={(event) =>
                setSettings({ ...settings, region: event.target.value })
              }
              placeholder={t.settings.regionPlaceholder}
              spellCheck={false}
            />
          </Field>
          <Toggle
            label={t.settings.pathStyle}
            hint={t.settings.pathStyleHint}
            checked={settings.pathStyle}
            onChange={(value) => setSettings({ ...settings, pathStyle: value })}
          />
        </>
      )}

      <Field label={isS3 ? t.settings.accessKey : t.settings.username}>
        <input
          value={settings.username}
          onChange={(event) =>
            setSettings({ ...settings, username: event.target.value })
          }
          placeholder={isS3 ? "Access Key" : t.settings.emailOrAccount}
          spellCheck={false}
        />
      </Field>

      <Field label={isS3 ? t.settings.secretKey : t.settings.password}>
        <input
          type="password"
          value={passwordInput}
          onChange={(event) => setPasswordInput(event.target.value)}
          placeholder={
            secrets?.password
              ? t.settings.savedReplacePlaceholder
              : t.settings.pasteSecret
          }
          spellCheck={false}
        />
      </Field>
      <div className="button-row">
        <button
          className="ghost"
          onClick={() => void saveSecret("password")}
          disabled={!!busy || !passwordInput.trim()}
        >
          {t.settings.saveKey}
        </button>
        <button
          className="ghost"
          onClick={() => void deleteSecret("password")}
          disabled={!!busy || !secrets?.password}
        >
          {t.settings.deleteKey}
        </button>
      </div>

      <Toggle
        label={t.settings.e2e}
        hint={t.settings.e2eHint}
        checked={settings.encryptEnabled}
        onChange={(value) =>
          setSettings({ ...settings, encryptEnabled: value })
        }
      />
      {settings.encryptEnabled && (
        <>
          <Field label={t.settings.syncPassphrase}>
            <input
              type="password"
              value={passphraseInput}
              onChange={(event) => setPassphraseInput(event.target.value)}
              placeholder={
                secrets?.passphrase
                  ? t.settings.passphraseSavedPlaceholder
                  : t.settings.passphrasePlaceholder
              }
              spellCheck={false}
            />
          </Field>
          <div className="button-row">
            <button
              className="ghost"
              onClick={() => void saveSecret("passphrase")}
              disabled={!!busy || !passphraseInput.trim()}
            >
              {t.settings.savePassphrase}
            </button>
            <button
              className="ghost"
              onClick={() => void deleteSecret("passphrase")}
              disabled={!!busy || !secrets?.passphrase}
            >
              {t.settings.deletePassphrase}
            </button>
          </div>
        </>
      )}

      <Toggle
        label={t.settings.autoSync}
        hint={t.settings.autoSyncHint}
        checked={settings.autoSync}
        onChange={(value) => setSettings({ ...settings, autoSync: value })}
      />

      <div className="button-row">
        <button
          className="primary"
          onClick={() => void saveSettings(settings)}
          disabled={!!busy}
        >
          {t.settings.saveSettings}
        </button>
        <button
          className="ghost"
          onClick={() => void testConnection()}
          disabled={!!busy || running}
        >
          {t.settings.testConnection}
        </button>
        <button
          className="ghost"
          onClick={() => void syncNow()}
          disabled={!!busy || running || !settings.enabled}
        >
          {t.settings.syncNow}
        </button>
      </div>

      <dl className="info-list">
        <dt>{t.settings.lastSync}</dt>
        <dd>
          {status?.lastSyncAt
            ? formatSyncTime(status.lastSyncAt)
            : t.settings.neverSynced}
        </dd>
        <dt>{t.settings.lastResult}</dt>
        <dd>
          {status?.lastError
            ? status.lastError
            : status?.lastSummary
              ? syncSummaryText(status.lastSummary, t)
              : "—"}
        </dd>
      </dl>

      {busy && <p className="hint">{busy}</p>}
      {message && <p className="hint">{message}</p>}
      {error && <p className="error-text">{error}</p>}
    </>
  );
}

function formatSyncTime(value: string): string {
  const time = new Date(value);
  if (Number.isNaN(time.getTime())) return value;
  return time.toLocaleString();
}

/// 跨会议声纹库：记住过的人下一场会自动认出；只留特征向量，不留录音。
function VoiceLibraryCard() {
  const { t } = useI18n();
  const [profiles, setProfiles] = useState<VoiceProfileInfo[]>([]);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    api
      .voiceLibrary()
      .then(setProfiles)
      .catch((reason) => setError(String(reason)));
  };

  useEffect(() => {
    void load();
  }, []);

  const rename = async (id: string, name: string) => {
    const clean = name.trim();
    const current = profiles.find((profile) => profile.id === id);
    if (!clean || clean === current?.name) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await api.renameVoiceProfile(id, clean);
      load();
      setMessage(t.settings.voiceRenamed);
    } catch (reason) {
      const text = String(reason);
      // 重名时后端会拒绝；告诉用户可以直接合并，而不是卡在错误上。
      setError(text.includes("同名") ? t.settings.voiceDuplicate : text);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    if (confirmRemove !== id) {
      setConfirmRemove(id);
      window.setTimeout(
        () => setConfirmRemove((current) => (current === id ? null : current)),
        3000,
      );
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await api.removeVoiceProfile(id);
      setConfirmRemove(null);
      load();
      setMessage(t.settings.voiceRemoved);
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(false);
    }
  };

  const merge = async (fromId: string, intoId: string) => {
    if (!intoId || intoId === fromId) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await api.mergeVoiceProfiles(fromId, intoId);
      load();
      setMessage(t.settings.voiceMerged);
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card">
      <div className="card-head">
        <h2>
          {fill(t.settings.voiceLibraryTitle, { count: profiles.length })}
        </h2>
        {profiles.length > 0 && (
          <span className="pill green">{t.settings.voiceLibraryPill}</span>
        )}
      </div>
      <p className="muted">{t.settings.voiceLibraryBody}</p>

      {profiles.length === 0 ? (
        <p className="muted">{t.settings.voiceLibraryEmpty}</p>
      ) : (
        <div className="template-list">
          {profiles.map((profile) => (
            <div className="voice-row" key={profile.id}>
              <VoiceProfileNameInput
                value={profile.name}
                disabled={busy}
                onSave={(name) => void rename(profile.id, name)}
              />
              <span className="muted">
                {fill(t.settings.voiceLibrarySamples, {
                  count: profile.samples,
                })}
              </span>
              <select
                value=""
                disabled={busy || profiles.length < 2}
                title={t.settings.voiceLibraryMerge}
                onChange={(event) => {
                  if (event.target.value) {
                    void merge(profile.id, event.target.value);
                  }
                }}
              >
                <option value="">{t.settings.voiceLibraryMerge}</option>
                {profiles
                  .filter((other) => other.id !== profile.id)
                  .map((other) => (
                    <option key={other.id} value={other.id}>
                      {other.name}
                    </option>
                  ))}
              </select>
              <button
                className={`ghost small ${confirmRemove === profile.id ? "danger" : ""}`}
                disabled={busy}
                onClick={() => void remove(profile.id)}
              >
                {confirmRemove === profile.id
                  ? t.settings.voiceRemoveConfirm
                  : t.common.delete}
              </button>
            </div>
          ))}
        </div>
      )}

      {message && <p className="hint">{message}</p>}
      {error && <p className="error-text">{error}</p>}
    </section>
  );
}

/// 声纹库里的名字改名：失焦或回车才提交，避免每敲一个字就打一次盘。
function VoiceProfileNameInput({
  value,
  disabled,
  onSave,
}: {
  value: string;
  disabled: boolean;
  onSave: (name: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    if (draft.trim() !== value.trim()) onSave(draft.trim());
  };
  return (
    <input
      className="voice-name"
      value={draft}
      disabled={disabled}
      spellCheck={false}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          commit();
          (event.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

function LaunchAtLoginRow({
  settings,
  onChange,
}: {
  settings: AppSettings;
  onChange: (patch: Partial<AppSettings>) => void;
}) {
  const { t } = useI18n();
  const [error, setError] = useState<string | null>(null);

  const apply = async (enabled: boolean) => {
    setError(null);
    try {
      const actual = await api.setLaunchAtLogin(enabled);
      onChange({ launchAtLogin: actual });
    } catch (reason) {
      setError(String(reason));
    }
  };

  return (
    <>
      <Toggle
        label={t.settings.launchAtLogin}
        hint={t.settings.launchAtLoginHint}
        checked={settings.launchAtLogin}
        onChange={(value) => void apply(value)}
      />
      {error && <p className="error-text">{error}</p>}
    </>
  );
}

function SubtitleCard({
  settings,
  onChange,
}: {
  settings: AppSettings;
  onChange: (patch: Partial<AppSettings>) => void;
}) {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .subtitleVisible()
      .then(setVisible)
      .catch(() => {});
  }, []);

  const toggleVisible = async () => {
    setError(null);
    try {
      if (visible) {
        await api.subtitleHide();
        setVisible(false);
      } else {
        await api.subtitleShow();
        setVisible(true);
      }
    } catch (reason) {
      setError(String(reason));
    }
  };

  const toggleCaptures = async (hidden: boolean) => {
    onChange({ hideFromCaptures: hidden });
    setError(null);
    setMessage(null);
    try {
      await api.setHideFromCaptures(hidden);
      setMessage(
        hidden ? t.settings.capturesHidden : t.settings.capturesVisible,
      );
    } catch (reason) {
      setError(String(reason));
    }
  };

  return (
    <section className="card">
      <div className="card-head">
        <h2>{t.settings.subtitlesTitle}</h2>
        <span className="pill">{t.settings.subtitlesPill}</span>
      </div>
      <p className="muted">{t.settings.subtitlesBody}</p>

      <Toggle
        label={t.settings.showSubtitles}
        hint={t.settings.showSubtitlesHint}
        checked={settings.display === "Subtitles"}
        onChange={(value) =>
          onChange({ display: value ? "Subtitles" : "Notes" })
        }
      />

      <Field label={t.settings.fontSize}>
        <input
          type="range"
          min={16}
          max={56}
          step={1}
          value={settings.subtitleFontSize}
          onChange={(event) =>
            onChange({ subtitleFontSize: Number(event.target.value) })
          }
        />
        <p className="hint">{Math.round(settings.subtitleFontSize)} px</p>
      </Field>

      <Field label={t.settings.opacity}>
        <input
          type="range"
          min={0.2}
          max={1}
          step={0.05}
          value={settings.overlayOpacity}
          onChange={(event) =>
            onChange({ overlayOpacity: Number(event.target.value) })
          }
        />
        <p className="hint">{Math.round(settings.overlayOpacity * 100)}%</p>
      </Field>

      <Toggle
        label={t.settings.hideCaptures}
        hint={t.settings.hideCapturesHint}
        checked={settings.hideFromCaptures}
        onChange={(value) => void toggleCaptures(value)}
      />

      <div className="button-row">
        <button className="ghost" onClick={() => void toggleVisible()}>
          {visible
            ? t.settings.hideSubtitles
            : t.settings.showSubtitlesButton}
        </button>
      </div>

      {message && <p className="hint">{message}</p>}
      {error && <p className="error-text">{error}</p>}
    </section>
  );
}

const PANE_ACCESSIBILITY = "com.apple.preference.security?Privacy_Accessibility";
const PANE_INPUT_MONITORING = "com.apple.preference.security?Privacy_ListenEvent";

// 全局快捷键权限 + 麦克风占用；都是只读探测，点按钮才会跳转系统设置。
function HotkeyCard({ platform }: { platform: string }) {
  const { t } = useI18n();
  const [status, setStatus] = useState<HotkeyStatus | null>(null);
  const [mic, setMic] = useState<MicUsage | null>(null);
  const [error, setError] = useState<string | null>(null);
  // 辅助功能、输入监控、Carbon 兜底都是 macOS 的东西，其它平台只说明现状。
  const isMac = platform === "macOS";

  const refresh = async () => {
    setError(null);
    try {
      const [nextStatus, nextMic] = await Promise.all([
        api.hotkeyStatus(),
        api.micUsage(),
      ]);
      setStatus(nextStatus);
      setMic(nextMic);
    } catch (reason) {
      setError(String(reason));
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const openPane = async (pane: string) => {
    setError(null);
    try {
      await api.openPrivacySettings(pane);
    } catch (reason) {
      setError(String(reason));
    }
  };

  const granted = (value: boolean | null) =>
    value === null
      ? t.settings.permissionUnavailable
      : value
        ? t.settings.granted
        : t.settings.notGranted;

  const modeLabel =
    status?.mode === "tap"
      ? "Right Option"
      : status?.mode === "carbon"
        ? `${status.combo} (Carbon)`
        : t.settings.notGranted;

  const micLabel = !mic
    ? t.common.detecting
    : mic.unknown
      ? t.settings.micUnknown
      : !mic.capturing
        ? t.settings.micIdle
        : mic.users.length > 0
          ? fill(t.settings.micInUse, {
              names: mic.users.map((user) => user.name).join(", "),
            })
          : t.settings.micUnknownApp;

  return (
    <section className="card">
      <div className="card-head">
        <h2>{t.settings.hotkeyTitle}</h2>
        <span className="pill">{modeLabel}</span>
      </div>
      <p className="muted">
        {isMac ? t.settings.hotkeyMacHint : t.settings.hotkeyOtherHint}
      </p>

      {isMac && (
        <>
          <div className="status-row">
            <span>{t.settings.accessibility}</span>
            <span className="pill">
              {granted(status?.permissions.accessibility ?? null)}
            </span>
          </div>
          <div className="status-row">
            <span>{t.settings.inputMonitoring}</span>
            <span className="pill">
              {granted(status?.permissions.inputMonitoring ?? null)}
            </span>
          </div>
        </>
      )}

      {status && status.guidance.length > 0 && (
        <ol className="guide-list">
          {status.guidance.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      )}

      <div className="button-row">
        {isMac && (
          <>
            <button className="ghost" onClick={() => void openPane(PANE_ACCESSIBILITY)}>
              {t.settings.openAccessibility}
            </button>
            <button
              className="ghost"
              onClick={() => void openPane(PANE_INPUT_MONITORING)}
            >
              {t.settings.openInputMonitoring}
            </button>
          </>
        )}
        <button className="ghost" onClick={() => void refresh()}>
          {t.settings.redetect}
        </button>
      </div>

      <div className="status-row">
        <span>{t.settings.mic}</span>
        <span className="pill">{micLabel}</span>
      </div>
      <p className="hint">
        {isMac
          ? t.settings.micDetectHintMac
          : t.settings.micDetectHintOther}
      </p>
      {error && <p className="error-text">{error}</p>}
    </section>
  );
}

const PANE_MICROPHONE = "com.apple.preference.security?Privacy_Microphone";
const PANE_SCREEN_RECORDING = "com.apple.preference.security?Privacy_ScreenCapture";

// 采集权限：麦克风与屏幕录制，只查询不弹框；「请求授权」才会让系统弹一次。
function PermissionCard({ platform }: { platform: string }) {
  const { t } = useI18n();
  const [status, setStatus] = useState<MediaPermissionStatus | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // 屏幕录制授权只存在于 macOS，其它平台不展示这一项。
  const isMac = platform === "macOS";

  const refresh = async () => {
    setError(null);
    try {
      setStatus(await api.mediaPermissions());
    } catch (reason) {
      setError(String(reason));
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const openPane = async (pane: string) => {
    setError(null);
    try {
      await api.openPrivacySettings(pane);
    } catch (reason) {
      setError(String(reason));
    }
  };

  const requestScreen = async () => {
    setError(null);
    setMessage(null);
    try {
      const granted = await api.requestScreenPermission();
      setMessage(
        granted ? t.settings.screenGranted : t.settings.screenDenied,
      );
      await refresh();
    } catch (reason) {
      setError(String(reason));
    }
  };

  // 打开一次采集流，系统才会把会译加进麦克风白名单并弹授权框。
  const requestMic = async () => {
    setError(null);
    setMessage(null);
    try {
      await api.startMic();
      await api.stopMic();
      setMessage(t.settings.micRequested);
      await refresh();
    } catch (reason) {
      await refresh();
      setError(fill(t.settings.micDenied, { error: String(reason) }));
    }
  };

  const micLabels: Record<string, string> = {
    authorized: t.setup.statusAuthorized,
    denied: t.setup.statusDenied,
    restricted: t.setup.statusRestricted,
    "not-determined": t.setup.statusNotDetermined,
    unknown: t.setup.statusUnknown,
  };
  const micLabel = status
    ? (micLabels[status.microphone] ?? status.microphone)
    : t.common.detecting;
  const screenLabel = status
    ? status.screenRecording
      ? t.settings.granted
      : t.settings.notGranted
    : t.common.detecting;

  return (
    <section className="card">
      <div className="card-head">
        <h2>{t.settings.permissionsTitle}</h2>
        <span className="pill">
          {isMac
            ? fill(t.settings.permissionsPillMc, {
                mic: micLabel,
                screen: screenLabel,
              })
            : fill(t.settings.permissionsPillMic, { mic: micLabel })}
        </span>
      </div>
      <p className="muted">
        {isMac
          ? t.settings.permissionsBodyMac
          : t.settings.permissionsBodyOther}
      </p>

      <div className="status-row">
        <span>{t.settings.mic}</span>
        <span className="pill">{micLabel}</span>
      </div>
      {isMac && (
        <div className="status-row">
          <span>{t.settings.screenRecording}</span>
          <span className="pill">{screenLabel}</span>
        </div>
      )}

      {status && status.guidance.length > 0 && (
        <ol className="guide-list">
          {status.guidance.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      )}

      <div className="button-row">
        {status && status.microphone !== "authorized" && (
          <button className="primary" onClick={() => void requestMic()}>
            {t.settings.requestMic}
          </button>
        )}
        {isMac && status && !status.screenRecording && (
          <button className="primary" onClick={() => void requestScreen()}>
            {t.settings.requestScreen}
          </button>
        )}
        <button className="ghost" onClick={() => void openPane(PANE_MICROPHONE)}>
          {t.settings.openMicSettings}
        </button>
        {isMac && (
          <button
            className="ghost"
            onClick={() => void openPane(PANE_SCREEN_RECORDING)}
          >
            {t.settings.openScreenSettings}
          </button>
        )}
        <button className="ghost" onClick={() => void refresh()}>
          {t.settings.redetect}
        </button>
      </div>

      {message && <p className="hint">{message}</p>}
      {error && <p className="error-text">{error}</p>}
    </section>
  );
}

type DownloadProgress = { downloaded: number; total: number };

function UpdateCard({ version }: { version: string | null }) {
  const { t } = useI18n();
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<UpdateCheck | null>(null);
  // 有签名清单时才拿到这个对象，代表「可以在应用内装」。
  const [installable, setInstallable] = useState<Update | null>(null);
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  const [installing, setInstalling] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const readNotes = async () => {
    const found = await api.checkUpdates().catch(() => null);
    setResult(found);
    return found;
  };

  const check = async () => {
    setChecking(true);
    setError(null);
    setMessage(null);
    setResult(null);
    setInstallable(null);
    try {
      const update = await checkUpdater();
      if (update?.available) {
        setInstallable(update);
        const found = await readNotes();
        if (!found?.notes.length)
          setMessage(fill(t.settings.foundNew, { version: update.version }));
      } else {
        setMessage(
          fill(t.settings.upToDate, { version: version ?? "" }).trim(),
        );
      }
    } catch (reason) {
      // 清单拿不到（老发布没有签名包、网络不通）：退回只读发布说明，仍然提示去发布页下载。
      const found = await readNotes();
      if (!found) {
        setError(String(reason));
      } else if (found.hasUpdate) {
        setMessage(t.settings.newVersionManual);
      } else {
        setMessage(fill(t.settings.upToDate, { version: found.latest }));
      }
    } finally {
      setChecking(false);
    }
  };

  const install = async () => {
    if (!installable) return;
    setError(null);
    setInstalling(t.settings.downloadingUpdate);
    let total = 0;
    let downloaded = 0;
    try {
      await installable.downloadAndInstall((event) => {
        if (event.event === "Started") {
          total = event.data.contentLength ?? 0;
          downloaded = 0;
          setProgress({ downloaded, total });
        } else if (event.event === "Progress") {
          downloaded += event.data.chunkLength;
          setProgress({ downloaded, total });
        } else if (event.event === "Finished") {
          setProgress(null);
          setInstalling(t.settings.installingUpdate);
        }
      });
      await api.restartApp();
    } catch (reason) {
      setInstalling(null);
      setProgress(null);
      setError(fill(t.settings.updateFailed, { error: String(reason) }));
    }
  };

  const percent =
    progress && progress.total > 0
      ? Math.min(100, (progress.downloaded / progress.total) * 100)
      : 0;
  const latest = installable?.version ?? result?.latest;

  const openRelease = async () => {
    if (!result?.url) return;
    try {
      await api.openReleasePage(result.url);
    } catch (reason) {
      setError(String(reason));
    }
  };

  return (
    <>
      <div className="card-head">
        <h2>{t.settings.updateTitle}</h2>
        <span className="pill">
          {installable
            ? t.settings.updatePillInApp
            : t.settings.updatePillGitHub}
        </span>
      </div>
      <p className="muted">
        {fill(t.settings.updateBody, { version: version ?? "—" })}
      </p>
      <div className="button-row">
        <button
          className="ghost"
          onClick={() => void check()}
          disabled={checking || !!installing}
        >
          {checking ? t.settings.checking : t.settings.checkUpdates}
        </button>
        {installable && (
          <button
            className="primary"
            onClick={() => void install()}
            disabled={!!installing}
          >
            {installing ??
              fill(t.settings.updateTo, { version: installable.version })}
          </button>
        )}
        {(result?.hasUpdate || installable) && result?.url && (
          <button
            className="ghost"
            onClick={() => void openRelease()}
            disabled={!!installing}
          >
            {t.settings.openRelease}
          </button>
        )}
      </div>

      {progress && progress.total > 0 && (
        <div className="model-bar">
          <span className="track">
            <span className="fill" style={{ width: `${percent}%` }} />
          </span>
          <span className="muted">
            {percent.toFixed(0)}% · {formatBytes(progress.downloaded)} /{" "}
            {formatBytes(progress.total)}
          </span>
        </div>
      )}

      {latest && (installable || result?.hasUpdate) && (
        <>
          <p className="muted">
            {t.settings.foundVersion} <strong>{latest}</strong>
          </p>
          {!!result?.notes.length && (
            <ul className="update-notes">
              {result.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          )}
        </>
      )}

      {message && <p className="hint">{message}</p>}
      {error && <p className="error-text">{error}</p>}
    </>
  );
}

function VoiceCloneCard() {
  const { t } = useI18n();
  const [providers, setProviders] = useState<VoiceCloneProvider[]>([]);
  const [clone, setClone] = useState<VoiceCloneSettings | null>(null);
  const [keyStatus, setKeyStatus] = useState<VoiceCloneKeyStatus | null>(null);
  const [keyInput, setKeyInput] = useState("");
  const [sampleText, setSampleText] = useState("");
  const [voiceId, setVoiceId] = useState("");
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.all([
      api.voiceCloneProviders(),
      api.voiceCloneDefaultSampleText(),
      api.voiceCloneSettings(),
    ])
      .then(([list, text, settings]) => {
        if (!alive) return;
        setProviders(list);
        setSampleText(text);
        setClone(settings);
        setVoiceId(settings.voiceIds[settings.provider] ?? "");
      })
      .catch((reason) => {
        if (alive) setError(String(reason));
      });
    return () => {
      alive = false;
    };
  }, []);

  const providerId = clone?.provider;

  useEffect(() => {
    if (!providerId) return;
    let alive = true;
    api
      .voiceCloneKeyStatus(providerId)
      .then((status) => {
        if (alive) setKeyStatus(status);
      })
      .catch(() => {
        if (alive) setKeyStatus(null);
      });
    return () => {
      alive = false;
    };
  }, [providerId]);

  if (!clone) {
    return (
      <>
        <h2>{t.settings.voiceTitle}</h2>
        <p className="muted">{t.settings.readingVoice}</p>
        {error && <p className="error-text">{error}</p>}
      </>
    );
  }

  const provider = providers.find((item) => item.id === clone.provider);
  const keyText = keyStatus?.saved
    ? t.settings.voiceKeySaved
    : keyStatus?.reusedFromAi
      ? t.settings.voiceKeyReused
      : t.settings.voiceNoKey;

  const patch = (next: VoiceCloneSettings) => {
    setClone(next);
    setError(null);
    api
      .saveVoiceCloneSettings(next)
      .catch((reason) => setError(String(reason)));
  };

  const saveKey = async () => {
    const key = keyInput.trim();
    if (!key) return;
    setBusy(t.app.savingKey);
    setError(null);
    try {
      await api.saveVoiceCloneKey(clone.provider, key);
      setKeyInput("");
      setKeyStatus(await api.voiceCloneKeyStatus(clone.provider));
      setMessage(t.settings.secretSaved);
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(null);
    }
  };

  const deleteKey = async () => {
    setBusy(t.app.deletingKey);
    setError(null);
    try {
      await api.deleteVoiceCloneKey(clone.provider);
      setKeyStatus(await api.voiceCloneKeyStatus(clone.provider));
      setMessage(t.settings.voiceKeyDeleted);
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(null);
    }
  };

  const enroll = async () => {
    if (!recording) {
      setError(null);
      setMessage(null);
      setBusy(t.settings.openingMic);
      try {
        await api.voiceSampleStart();
        setRecording(true);
        setMessage(t.settings.recordingHint);
      } catch (reason) {
        setError(String(reason));
      } finally {
        setBusy(null);
      }
      return;
    }
    setBusy(t.settings.uploadingClone);
    setError(null);
    try {
      const sample = await api.voiceSampleStop();
      setRecording(false);
      if (!sample) {
        setMessage(null);
        return;
      }
      setMessage(
        fill(t.settings.recordedSeconds, { seconds: sample.seconds.toFixed(1) }),
      );
      const id = await api.voiceCloneEnroll(
        clone.provider,
        sample.path,
        provider?.needsSampleText ? sampleText : null,
      );
      setClone({
        ...clone,
        enabled: true,
        voiceIds: { ...clone.voiceIds, [clone.provider]: id },
      });
      setVoiceId(id);
      setKeyStatus(await api.voiceCloneKeyStatus(clone.provider));
      setMessage(fill(t.settings.cloneSuccess, { id }));
    } catch (reason) {
      setRecording(false);
      setError(String(reason));
    } finally {
      setBusy(null);
    }
  };

  const cancelRecord = async () => {
    await api.voiceSampleCancel().catch(() => undefined);
    setRecording(false);
    setMessage(null);
  };

  const preview = async () => {
    setBusy(t.settings.synthesizing);
    setError(null);
    try {
      await api.previewCloneVoice(sampleText || null);
      setMessage(t.settings.playingClone);
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div className="card-head">
        <h2>{t.settings.voiceTitle}</h2>
        <span
          className={`pill ${
            keyStatus?.saved || keyStatus?.reusedFromAi ? "green" : ""
          }`}
        >
          {keyText}
        </span>
      </div>
      <p className="muted">{t.settings.voiceBody}</p>

      <Toggle
        label={t.settings.voiceToggle}
        hint={t.settings.voiceToggleHint}
        checked={clone.enabled}
        onChange={(value) => patch({ ...clone, enabled: value })}
      />

      <Field label={t.settings.platform}>
        <select
          value={clone.provider}
          onChange={(event) => {
            const id = event.target.value;
            setVoiceId(clone.voiceIds[id] ?? "");
            patch({ ...clone, provider: id });
          }}
        >
          {providers.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </Field>

      <Field label={t.settings.model}>
        <select
          value={clone.models[clone.provider] ?? provider?.models[0] ?? ""}
          onChange={(event) =>
            patch({
              ...clone,
              models: { ...clone.models, [clone.provider]: event.target.value },
            })
          }
        >
          {(provider?.models ?? []).map((model) => (
            <option key={model} value={model}>
              {model}
            </option>
          ))}
        </select>
      </Field>

      {provider?.keyUrl && (
        <p className="hint mono">
          {fill(t.settings.getKey, { url: provider.keyUrl })}
        </p>
      )}

      <Field label={t.settings.apiKey}>
        <input
          type="password"
          value={keyInput}
          onChange={(event) => setKeyInput(event.target.value)}
          placeholder={
            keyStatus?.saved
              ? t.settings.keySavedPlaceholder
              : t.settings.pastePlatformKey
          }
          spellCheck={false}
        />
      </Field>
      <div className="button-row">
        <button
          className="ghost"
          onClick={saveKey}
          disabled={!!busy || !keyInput.trim()}
        >
          {t.settings.saveKey}
        </button>
        <button
          className="ghost"
          onClick={deleteKey}
          disabled={!!busy || !keyStatus?.saved}
        >
          {t.settings.deleteKey}
        </button>
      </div>

      <Field label={t.settings.sampleText}>
        <textarea
          value={sampleText}
          onChange={(event) => setSampleText(event.target.value)}
          rows={3}
        />
      </Field>
      <p className="hint">{t.settings.sampleHint}</p>

      <Field label={t.settings.voiceId}>
        <input
          value={voiceId}
          onChange={(event) => setVoiceId(event.target.value)}
          onBlur={() =>
            patch({
              ...clone,
              voiceIds: {
                ...clone.voiceIds,
                [clone.provider]: voiceId.trim(),
              },
            })
          }
          placeholder={t.settings.voiceIdPlaceholder}
          spellCheck={false}
        />
      </Field>

      <div className="button-row">
        <button
          className={recording ? "ghost" : "primary"}
          onClick={enroll}
          disabled={!!busy}
        >
          {recording ? t.settings.stopAndClone : t.settings.recordClone}
        </button>
        {recording && (
          <button className="ghost" onClick={cancelRecord} disabled={!!busy}>
            {t.settings.cancelRecording}
          </button>
        )}
        <button
          className="ghost"
          onClick={preview}
          disabled={!!busy || !voiceId.trim()}
        >
          {t.settings.previewVoice}
        </button>
      </div>

      {busy && <p className="hint">{busy}</p>}
      {message && <p className="hint">{message}</p>}
      {error && <p className="error-text">{error}</p>}
    </>
  );
}

function GlossaryEditor({
  glossary,
  onSave,
  onDelete,
}: {
  glossary: GlossaryTerm[];
  onSave: (term: GlossaryTerm) => void;
  onDelete: (term: string) => void;
}) {
  const { t } = useI18n();
  const [term, setTerm] = useState("");
  const [aliases, setAliases] = useState("");
  const [misheard, setMisheard] = useState("");

  const split = (value: string) =>
    value
      .split(/[,，、;；\s]+/)
      .map((item) => item.trim())
      .filter(Boolean);

  const add = () => {
    const name = term.trim();
    if (!name) return;
    const next: GlossaryTerm = {
      term: name,
      aliases: split(aliases),
      misheard: split(misheard),
    };
    onSave(next);
    setTerm("");
    setAliases("");
    setMisheard("");
  };

  return (
    <div className="glossary">
      <div className="glossary-form">
        <input
          value={term}
          onChange={(event) => setTerm(event.target.value)}
          placeholder={t.settings.glossaryTermPlaceholder}
        />
        <input
          value={aliases}
          onChange={(event) => setAliases(event.target.value)}
          placeholder={t.settings.glossaryAliasesPlaceholder}
          spellCheck={false}
        />
        <input
          value={misheard}
          onChange={(event) => setMisheard(event.target.value)}
          placeholder={t.settings.glossaryMisheardPlaceholder}
          spellCheck={false}
          onKeyDown={(event) => {
            if (event.key === "Enter") add();
          }}
        />
        <button className="primary small" onClick={add} disabled={!term.trim()}>
          {t.common.add}
        </button>
      </div>

      <div className="template-list">
        {glossary.map((item) => (
          <div key={item.term} className="template-row">
            <span className="template-name">{item.term}</span>
            <span className="muted">
              {[...item.aliases, ...item.misheard].join(" / ") || "—"}
            </span>
            <button className="ghost small" onClick={() => onDelete(item.term)}>
              {t.common.delete}
            </button>
          </div>
        ))}
        {glossary.length === 0 && (
          <p className="muted">{t.settings.glossaryEmpty}</p>
        )}
      </div>
    </div>
  );
}

function TemplateRow({
  template,
  onSave,
  onDelete,
}: {
  template: NoteTemplate;
  onSave: (template: NoteTemplate) => void;
  onDelete: (id: string) => void;
}) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(template.name);
  const [focus, setFocus] = useState(template.focus);

  if (!editing) {
    return (
      <div className="template-row">
        <span className="template-name">{template.name}</span>
        <span className="muted">{template.focus}</span>
        <button className="ghost small" onClick={() => setEditing(true)}>
          {t.common.edit}
        </button>
        <button className="ghost small" onClick={() => onDelete(template.id)}>
          {t.common.delete}
        </button>
      </div>
    );
  }
  return (
    <div className="template-row editing">
      <input
        value={name}
        onChange={(event) => setName(event.target.value)}
        placeholder={t.settings.templateNamePlaceholder}
      />
      <textarea
        value={focus}
        onChange={(event) => setFocus(event.target.value)}
        rows={2}
        placeholder={t.settings.templateFocusPlaceholder}
      />
      <div className="button-row">
        <button
          className="primary small"
          onClick={() => {
            onSave({ ...template, name: name.trim() || template.name, focus });
            setEditing(false);
          }}
        >
          {t.common.save}
        </button>
        <button className="ghost small" onClick={() => setEditing(false)}>
          {t.common.cancel}
        </button>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="toggle-row">
      <span>
        <b>{label}</b>
        {hint && <small>{hint}</small>}
      </span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

/// 输入检查：麦克风与电脑声音的电平，合并成一张卡，默认只放设备页。
function InputCheckCard({
  micOn,
  micLevel,
  micError,
  onToggleMic,
  systemAudioOn,
  systemAudioLevel,
  systemAudioError,
  onToggleSystemAudio,
}: {
  micOn: boolean;
  micLevel: number;
  micError: string | null;
  onToggleMic: () => void;
  systemAudioOn: boolean;
  systemAudioLevel: number;
  systemAudioError: string | null;
  onToggleSystemAudio: () => void;
}) {
  const { t } = useI18n();
  return (
    <section className="card">
      <div className="card-head">
        <h2>{t.settings.inputCheckTitle}</h2>
        <span className="pill">{t.settings.inputCheckPill}</span>
      </div>
      <p className="muted">{t.settings.inputCheckBody}</p>

      <div className="status-row">
        <span>{t.settings.mic}</span>
        <span className="muted">
          {micOn ? t.settings.readingLevel : t.common.notStarted}
        </span>
      </div>
      <div className={`level-track ${micOn ? "on" : ""}`}>
        <div
          className="level-fill"
          style={{ width: `${Math.round(micLevel * 100)}%` }}
        />
      </div>
      <div className="button-row">
        <button className={micOn ? "ghost" : "primary"} onClick={onToggleMic}>
          {micOn ? t.settings.stopMic : t.settings.checkMic}
        </button>
      </div>
      {micError && <p className="error-text">{micError}</p>}

      <div className="status-row">
        <span>{t.settings.systemAudio}</span>
        <span className="muted">
          {systemAudioOn ? t.settings.readingLevel : t.common.notStarted}
        </span>
      </div>
      <div className={`level-track ${systemAudioOn ? "on" : ""}`}>
        <div
          className="level-fill"
          style={{ width: `${Math.round(systemAudioLevel * 100)}%` }}
        />
      </div>
      <div className="button-row">
        <button
          className={systemAudioOn ? "ghost" : "primary"}
          onClick={onToggleSystemAudio}
        >
          {systemAudioOn
            ? t.settings.stopSystemAudio
            : t.settings.checkSystemAudio}
        </button>
      </div>
      {systemAudioError && <p className="error-text">{systemAudioError}</p>}
    </section>
  );
}

/// 本机识别相关的全部模型：识别权重、断句、声纹、会后分段。
function LocalModelsCard({
  settings,
  onChange,
  modelDownload,
  modelNotes,
  onDownloadModel,
  onDownloadModels,
  onCancelModelDownload,
}: {
  settings: AppSettings;
  onChange: (patch: Partial<AppSettings>) => void;
  modelDownload: ModelProgressPayload | null;
  modelNotes: Record<string, string>;
  onDownloadModel: (model: string) => void;
  onDownloadModels: (models: string[]) => void;
  onCancelModelDownload: (model: string) => void;
}) {
  const { t } = useI18n();
  const [statuses, setStatuses] = useState<ModelFileStatus[]>([]);

  const refresh = () => {
    api.modelStatus().then(setStatuses).catch(() => {});
  };

  useEffect(() => {
    void refresh();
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
  }, []);

  // 识别、断句、声纹、分段按顺序补齐；识别模型下载时本来就会带上断句与声纹。
  const ids = [settings.asrModel, "vad", "speaker", "diarization"];
  const statusOf = (id: string) => statuses.find((item) => item.id === id);
  const missing = ids.filter((id) => {
    const status = statusOf(id);
    return status && !status.ready;
  });
  const missingBytes = missing.reduce(
    (sum, id) => {
      const status = statusOf(id);
      return sum + Math.max(0, (status?.totalBytes ?? 0) - (status?.verifiedBytes ?? 0));
    },
    0,
  );
  const allReady =
    statuses.length > 0 && ids.every((id) => statusOf(id)?.ready === true);

  // 下载状态取 App 层的全局值：切标签、切页面都不会打断，回来还能看到进度。
  const row = (id: string) => (
    <ModelDownloadRow
      model={id}
      downloading={modelDownload?.model === id}
      progress={modelDownload?.model === id ? modelDownload : null}
      note={modelNotes[id] ?? null}
      onDownload={onDownloadModel}
      onCancel={onCancelModelDownload}
    />
  );

  return (
    <section className="card">
      <div className="card-head">
        <h2>{t.settings.modelsTitle}</h2>
        {allReady ? (
          <span className="pill green">{t.settings.allReady}</span>
        ) : modelDownload ? (
          <span className="pill">{t.settings.filling}</span>
        ) : (
          <button
            className="ghost small"
            disabled={missing.length === 0}
            onClick={() => onDownloadModels(missing)}
          >
            {missingBytes > 0
              ? fill(t.settings.fillAllWithSize, {
                  size: Math.round(missingBytes / 1_000_000),
                })
              : t.settings.fillAll}
          </button>
        )}
      </div>
      <p className="muted">{t.settings.modelsBody}</p>

      <Field label={t.settings.asrModel}>
        <select
          value={settings.asrModel}
          onChange={(event) => onChange({ asrModel: event.target.value })}
        >
          <option value="sensevoice">{t.settings.sensevoice}</option>
          <option value="whisper-base">{t.settings.whisperBase}</option>
          <option value="whisper-small">{t.settings.whisperSmall}</option>
        </select>
      </Field>

      {row(settings.asrModel)}

      <Toggle
        label={t.settings.chinaMirror}
        hint={t.settings.chinaMirrorHint}
        checked={settings.chinaMirror}
        onChange={(value) => onChange({ chinaMirror: value })}
      />

      <div className="model-list">
        <h3>
          {t.settings.vadSpeaker} <small>{t.settings.withAsr}</small>
        </h3>
        <div className="model-item">
          <b>{t.settings.silero}</b>
          {row("vad")}
        </div>
        <div className="model-item">
          <b>{t.settings.campp}</b>
          {row("speaker")}
        </div>
      </div>

      <div className="model-list">
        <h3>
          {t.settings.diarization} <small>{t.settings.onDemand}</small>
        </h3>
        <div className="model-item">
          <b>{t.settings.pyannote}</b>
          {row("diarization")}
        </div>
      </div>

      <p className="hint">{t.settings.modelsHint}</p>
    </section>
  );
}

/// 数据目录：默认在系统位置，也可以搬到别的磁盘；迁移有进度，改完可立刻重启。
function StorageCard(props: Props) {
  const { t } = useI18n();
  const [usage, setUsage] = useState<DataUsage | null>(null);
  const [manual, setManual] = useState("");
  const status = props.dataDir;
  const busy = props.dataBusy;
  const migration = props.dataMigration;
  // 目录不可用时「configured != current」是回落造成的，不是等着重启生效的改动。
  const pending =
    !!status && !status.issue && status.configured !== status.current;

  useEffect(() => {
    api
      .dataDirUsage()
      .then(setUsage)
      .catch(() => {});
  }, []);

  const applyManual = () => {
    const path = manual.trim();
    if (!path) return;
    props.onApplyDataDir(path);
    setManual("");
  };

  const percent =
    migration && migration.total > 0
      ? Math.min(100, (migration.copied / migration.total) * 100)
      : 0;

  return (
    <section className="card">
      <div className="card-head">
        <h2>{t.settings.storageTitle}</h2>
        <span className="pill">
          {status?.custom ? t.settings.customDir : t.settings.defaultDir}
        </span>
      </div>
      <p className="muted">{t.settings.storageBody}</p>

      <div className="status-row">
        <span>{t.settings.currentDir}</span>
        <span className="mono">
          {status?.current ?? t.common.reading}
        </span>
      </div>
      {pending && (
        <div className="status-row">
          <span>{t.settings.afterRestart}</span>
          <span className="mono">{status?.configured}</span>
        </div>
      )}
      {status?.issue && (
        <p className="error-text">
          {status.issue.kind === "missing"
            ? fill(t.settings.dirIssueMissing, {
                path: status.issue.requested,
              })
            : fill(t.settings.dirIssueUnwritable, {
                path: status.issue.requested,
                reason: status.issue.reason,
              })}
        </p>
      )}

      {usage && (
        <div className="status-rows">
          <div className="status-row">
            <span>{t.settings.sessionsUsage}</span>
            <span className="mono">{formatBytes(usage.sessions)}</span>
          </div>
          <div className="status-row">
            <span>{t.settings.modelsUsage}</span>
            <span className="mono">{formatBytes(usage.models)}</span>
          </div>
          <div className="status-row">
            <span>{t.settings.recordingsUsage}</span>
            <span className="mono">{formatBytes(usage.recordings)}</span>
          </div>
          <div className="status-row">
            <span>{t.settings.logsUsage}</span>
            <span className="mono">
              {formatBytes(usage.logs + usage.other + usage.settings)}
            </span>
          </div>
        </div>
      )}

      {migration && (
        <div className="model-bar">
          <span className="track">
            <span className="fill" style={{ width: `${percent}%` }} />
          </span>
          <span className="muted">
            {fill(t.settings.copyingProgress, {
              percent: percent.toFixed(0),
              done: formatBytes(migration.copied),
              total: formatBytes(migration.total),
            })}
          </span>
        </div>
      )}

      <div className="button-row">
        <button className="ghost" disabled={!!busy} onClick={props.onPickDataDir}>
          {busy ?? t.settings.changeDir}
        </button>
        {busy && (
          <button className="ghost" onClick={props.onCancelDataMigration}>
            {t.common.cancel}
          </button>
        )}
        {status?.custom && !busy && (
          <button className="ghost" onClick={() => props.onApplyDataDir(null)}>
            {t.settings.restoreDefault}
          </button>
        )}
        {pending && (
          <button className="ghost" onClick={props.onRestartApp}>
            {t.settings.restartApp}
          </button>
        )}
        <button className="ghost" onClick={props.onOpenDataDir}>
          {t.settings.openDir}
        </button>
      </div>

      <Field label={t.settings.manualPathLabel}>
        <input
          value={manual}
          placeholder="/Volumes/USB/MeetraData"
          disabled={!!busy}
          onChange={(event) => setManual(event.target.value)}
        />
      </Field>
      <button
        className="ghost small"
        disabled={!manual.trim() || !!busy}
        onClick={applyManual}
      >
        {t.settings.useThisDir}
      </button>

      <p className="hint">{t.settings.storageHint}</p>
      {props.dataNote && <p className="hint">{props.dataNote}</p>}
      {props.dataError && <p className="error-text">{props.dataError}</p>}

      {/* 普通用户不会配 WebDAV / S3，默认收起；需要的人点开就有完整能力。 */}
      <details className="advanced">
        <summary>
          <span>{t.settings.advanced}</span>
          <small>{t.settings.advancedHint}</small>
        </summary>
        <div className="advanced-body">
          <SyncCard />
          <PairingCard />
        </div>
      </details>
    </section>
  );
}
