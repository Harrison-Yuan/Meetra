import { useEffect, useState, type CSSProperties } from "react";
import {
  Camera,
  Captions,
  Check,
  Mic,
  Mic2,
  MicOff,
  Monitor,
  Pause,
  Play,
  Sparkles,
  Square,
  Users,
  type LucideIcon,
} from "lucide-react";
import { voiceNumbersFromLines } from "./format";
import { fill, useI18n } from "./i18n";
import {
  counterpartLanguage,
  languageLabel,
  LANGUAGES,
  sameSpokenLanguage,
} from "./languages";
import { ModelDownloadRow } from "./ModelDownloadRow";
import type {
  MeetingEndPendingPayload,
  MeetingMode,
  MeetingNotes,
  MeetingState,
  PartialLine,
  TranscriptLine,
} from "./types";

function clock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const minutes = String(Math.floor(total / 60)).padStart(2, "0");
  const rest = String(total % 60).padStart(2, "0");
  return `${minutes}:${rest}`;
}

/// 官网同款的三根跳动电平条；`--v` 交给 CSS，动画在原值上下呼吸，
/// 既有真实电平的起伏，静音时也不会完全僵住。
function LevelBars({ level, on }: { level: number; on: boolean }) {
  const value = on ? Math.max(0.16, Math.min(1, level * 1.8)) : 0.16;
  return (
    <span className={`level-bars ${on ? "on" : "off"}`} aria-hidden="true">
      {[1, 0.72, 0.9].map((scale, index) => (
        <i
          key={index}
          style={{ "--v": Math.max(0.14, value * scale) } as CSSProperties}
        />
      ))}
    </span>
  );
}

function ChannelChip({
  icon: Icon,
  label,
  tone,
  on,
  level,
}: {
  icon: LucideIcon;
  label: string;
  tone: "indigo" | "mint";
  on: boolean;
  level: number;
}) {
  return (
    <span className={`channel-chip ${tone} ${on ? "" : "off"}`}>
      <Icon size={13} />
      <span>{label}</span>
      <LevelBars level={level} on={on} />
    </span>
  );
}

/// 会中给一个声音起名：回车或失焦提交，直接改名并记住声纹。
function VoiceChip({
  label,
  name,
  enrolled,
  hint,
  onSave,
}: {
  label: string;
  name: string;
  enrolled: boolean;
  hint: string;
  onSave: (name: string) => void;
}) {
  const [draft, setDraft] = useState(name);
  useEffect(() => setDraft(name), [name]);
  const commit = () => {
    const next = draft.trim();
    if (next && next !== name.trim()) onSave(next);
  };
  return (
    <label className={`voice-chip ${enrolled ? "on" : ""}`} title={hint}>
      {enrolled && <Check size={11} />}
      <input
        value={draft}
        placeholder={label}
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
    </label>
  );
}

interface Props {
  state: MeetingState;
  elapsed: number;
  micEnabled: boolean;
  /** 当前电平（0–1），用于两路音频的跳动条。 */
  micLevel: number;
  systemAudioLevel: number;
  lines: TranscriptLine[];
  /** 声纹库会中认出的名字：声音编号 → 名字。 */
  voiceNames?: Record<number, string>;
  /** 已经记住声纹的声音；芯片上打勾。 */
  voiceEnrolled?: Record<number, boolean>;
  /** 给某个声音起名：改名并记住声纹。 */
  onNameVoice: (voice: number, name: string) => void;
  /** 会议形式：线上分电脑 / 麦克风，线下多人共麦按声音分人。 */
  mode: MeetingMode;
  onModeChange: (mode: MeetingMode) => void;
  /** 会中滚动生成的纪要；还没生成时为 null。 */
  notes: MeetingNotes | null;
  partials: PartialLine[];
  /** 已经插进这场会议的截图，`url` 是 data URL。 */
  snapshots: Array<{ id: string; t: number; url: string }>;
  snapshotBusy: boolean;
  /** 当前识别模型；没下载时直接在面板里给出下载入口。 */
  model: string;
  modelMissing: boolean;
  /** 后台下载进度（可能是在首次引导里发起的）。 */
  modelDownload: { model: string; downloaded: number; total: number } | null;
  modelNote: string | null;
  onDownloadModel: (model: string) => void;
  onCancelModelDownload: (model: string) => void;
  /** 字幕翻译：把我听到的译成我的语言。 */
  translationOn: boolean;
  target: string;
  /** 同声传译：把我说的话译成对方语言。 */
  speakTarget: string;
  speakEnabled: boolean;
  /** 系统首选语言，把「跟随系统」显示成具体语言。 */
  systemLanguage: string;
  /** 没装虚拟声卡时，同传译文进不了会议软件，只能在面板里提示。 */
  virtualMicReady: boolean;
  onTranslationChange: (enabled: boolean) => void;
  onTargetChange: (code: string) => void;
  onSpeakTargetChange: (code: string) => void;
  onToggleSpeak: (enabled: boolean) => void;
  busy: boolean;
  error: string | null;
  onStart: () => void;
  onPause: (paused: boolean) => void;
  onStop: () => void;
  onToggleMic: () => void;
  onSnapshot: () => void;
  onDismissError: () => void;
  /** 自动结束倒计时；null 表示没有。 */
  endPending: MeetingEndPendingPayload | null;
  /** 距离自动结束还有几秒。 */
  endSeconds: number;
  onKeepGoing: () => void;
}

export function LiveView({
  state,
  elapsed,
  micEnabled,
  micLevel,
  systemAudioLevel,
  lines,
  voiceNames,
  voiceEnrolled,
  onNameVoice,
  mode,
  onModeChange,
  notes,
  partials,
  snapshots,
  snapshotBusy,
  model,
  modelMissing,
  modelDownload,
  modelNote,
  onDownloadModel,
  onCancelModelDownload,
  translationOn,
  target,
  speakTarget,
  speakEnabled,
  systemLanguage,
  virtualMicReady,
  onTranslationChange,
  onTargetChange,
  onSpeakTargetChange,
  onToggleSpeak,
  busy,
  error,
  onStart,
  onPause,
  onStop,
  onToggleMic,
  onSnapshot,
  onDismissError,
  endPending,
  endSeconds,
  onKeepGoing,
}: Props) {
  const { t } = useI18n();
  const running = state === "listening";
  const paused = state === "paused";
  const active = running || paused;
  const room = mode === "Room";
  const [tab, setTab] = useState<"transcript" | "notes">("transcript");
  const numbers = room ? voiceNumbersFromLines(lines, null) : null;
  // 会中已经开口的声音；按出场顺序排，新声音一出现就多一枚芯片。
  const roomVoices = room
    ? Array.from(
        new Set(
          lines
            .map((line) => line.voice)
            .filter((voice): voice is number => voice != null),
        ),
      ).sort((a, b) => a - b)
    : [];
  // 会议和设置页共用同一个采集器：会中看的是「正在收听」，不是设置页的试听开关。
  const channelsLive = running;

  /** 线下会议按声纹编号，线上会议还是「麦克风 / 电脑」。 */
  const tagOf = (line: TranscriptLine): { text: string; tone: string } => {
    if (!room) {
      return line.speaker === "me"
        ? { text: t.live.mic, tone: "me" }
        : { text: t.live.computer, tone: "them" };
    }
    const number = line.voice == null ? undefined : numbers?.get(line.voice);
    // 声纹库认出了老面孔就直接显示名字，比「发言人 3」更好认。
    const named = line.voice == null ? undefined : voiceNames?.[line.voice];
    if (named) return { text: named, tone: "them" };
    return {
      text: number ? fill(t.common.speakerN, { number }) : t.common.speaker,
      tone: "them",
    };
  };

  return (
    <section className="live">
      <header className="live-head">
        <div>
          <p className="live-eyebrow">
            <Sparkles size={12} />
            {t.live.eyebrow}
          </p>
          <h1>{active ? t.live.titleActive : t.live.titleIdle}</h1>
          <p className="live-sub">
            {active
              ? room
                ? t.live.subActiveRoom
                : t.live.subActiveOnline
              : t.live.subIdle}
          </p>
        </div>
        <div className="live-status">
          <span
            className={`live-dot ${running ? "on" : paused ? "paused" : ""}`}
          />
          <span>
            {running
              ? t.live.statusListening
              : paused
                ? t.live.statusPaused
                : t.live.statusIdle}
          </span>
          {active && room && (
            <span className="live-mode-tag">{t.live.roomTag}</span>
          )}
          {active && <b className="live-clock">{clock(elapsed)}</b>}
        </div>
      </header>

      {active && (
        <div className="live-channels">
          {!room && (
            <ChannelChip
              icon={Monitor}
              label={t.live.systemAudio}
              tone="indigo"
              on={channelsLive}
              level={systemAudioLevel}
            />
          )}
          <ChannelChip
            icon={Mic2}
            label={room ? t.live.micMulti : t.live.mic}
            tone="mint"
            on={channelsLive && micEnabled}
            level={micLevel}
          />
          <span className="live-channels-state">
            <Captions size={13} />
            {translationOn ? t.live.translationOn : t.live.sourceOnly}
          </span>
        </div>
      )}

      {active && room && roomVoices.length > 0 && (
        <div className="live-voices">
          <span className="live-voices-label">
            <Users size={12} />
            {t.live.peopleInRoom}
          </span>
          {roomVoices.map((voice) => {
            const number = numbers?.get(voice);
            return (
              <VoiceChip
                key={voice}
                label={
                  number ? fill(t.common.speakerN, { number }) : t.common.speaker
                }
                name={voiceNames?.[voice] ?? ""}
                enrolled={voiceEnrolled?.[voice] === true}
                hint={t.live.nameVoiceHint}
                onSave={(name) => onNameVoice(voice, name)}
              />
            );
          })}
        </div>
      )}

      {error && (
        <div className="banner error live-banner">
          <span>{error}</span>
          <button onClick={onDismissError}>{t.common.close}</button>
        </div>
      )}

      {active && endPending && (
        <div className="banner warn live-banner">
          <span>
            {fill(
              endPending.reason === "appLeft"
                ? t.live.endAppLeft
                : t.live.endSilence,
              { name: endPending.name ?? "", seconds: endSeconds },
            )}
          </span>
          <button onClick={onKeepGoing}>{t.live.keepGoing}</button>
        </div>
      )}

      {!active && modelMissing && (
        <section className="card live-model">
          <div>
            <h2>{t.live.needModelTitle}</h2>
            <p className="muted">{t.live.needModelBody}</p>
          </div>
          <ModelDownloadRow
            model={model}
            progress={
              modelDownload?.model === model ? modelDownload : null
            }
            downloading={modelDownload?.model === model}
            note={modelNote}
            onDownload={onDownloadModel}
            onCancel={onCancelModelDownload}
          />
        </section>
      )}

      {!active && lines.length === 0 ? (
        <div className="live-hero">
          <div className="segmented" role="group" aria-label={t.live.modeLabel}>
            <button
              type="button"
              className={mode === "Online" ? "active" : ""}
              onClick={() => onModeChange("Online")}
            >
              {t.live.onlineMeeting}
            </button>
            <button
              type="button"
              className={mode === "Room" ? "active" : ""}
              onClick={() => onModeChange("Room")}
            >
              {t.live.roomMeeting}
            </button>
          </div>
          <p className="live-mode-hint">
            {room ? t.live.roomHint : t.live.onlineHint}
          </p>
          <button
            className="live-start"
            disabled={busy || modelMissing}
            onClick={onStart}
          >
            <Mic size={16} />
            {modelMissing
              ? t.live.downloadFirst
              : busy
                ? t.live.loadingModel
                : t.live.startMeeting}
          </button>
        </div>
      ) : active ? (
        <div className="live-controls">
          <button
            className="primary"
            disabled={busy}
            onClick={() => onPause(running)}
          >
            {running ? <Pause size={14} /> : <Play size={14} />}
            {running ? t.live.pause : t.live.resume}
          </button>
          <button className="ghost" disabled={busy} onClick={onStop}>
            <Square size={12} />
            {t.live.stopSave}
          </button>
          <button
            className={`ghost ${micEnabled ? "" : "off"}`}
            onClick={onToggleMic}
          >
            {micEnabled ? <Mic2 size={14} /> : <MicOff size={14} />}
            {micEnabled ? t.live.micOn : t.live.micOff}
          </button>
          <button
            className="ghost"
            disabled={snapshotBusy}
            onClick={onSnapshot}
          >
            <Camera size={14} />
            {snapshotBusy ? t.live.regionCapturing : t.live.insertSnapshot}
          </button>
        </div>
      ) : null}

      <TranslationBar
        active={active}
        translationOn={translationOn}
        target={target}
        speakTarget={speakTarget}
        speakEnabled={speakEnabled}
        systemLanguage={systemLanguage}
        virtualMicReady={virtualMicReady}
        onTranslationChange={onTranslationChange}
        onTargetChange={onTargetChange}
        onSpeakTargetChange={onSpeakTargetChange}
        onToggleSpeak={onToggleSpeak}
      />

      {snapshots.length > 0 && (
        <div className="live-snips">
          {snapshots.map((snapshot) => (
            <figure key={snapshot.id} className="live-snip">
              <img
                src={snapshot.url}
                alt={fill(t.live.snapshotAlt, { time: clock(snapshot.t) })}
              />
              <figcaption>{clock(snapshot.t)}</figcaption>
            </figure>
          ))}
        </div>
      )}

      {(active || lines.length > 0) && (
        <>
      <div className="live-tabs">
        <button
          className={tab === "transcript" ? "active" : ""}
          onClick={() => setTab("transcript")}
        >
           {t.live.tabTranscript}
        </button>
        <button
          className={tab === "notes" ? "active" : ""}
          onClick={() => setTab("notes")}
        >
           {t.live.tabNotes}
        </button>
      </div>

      {tab === "notes" ? (
        <div className="live-body">
          {notes ? (
            <article className="live-notes">
              {notes.title && <h2>{notes.title}</h2>}
              {notes.summary && (
                <p className="live-notes-summary">{notes.summary}</p>
              )}
              {notes.topics.length > 0 && (
                <section>
                  <h3>{t.notes.topics}</h3>
                  {notes.topics.map((topic) => (
                    <div className="live-note-topic" key={topic.start + topic.title}>
                      <b>
                        {clock(topic.start)} · {topic.title}
                      </b>
                      {topic.summary && <p>{topic.summary}</p>}
                      {topic.points.length > 0 && (
                        <ul>
                          {topic.points.map((point, index) => (
                            <li key={index}>{point}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
                </section>
              )}
              {notes.sections?.map((section) => (
                <section key={section.key}>
                  <h3>{section.title}</h3>
                  <ul>
                    {section.items.map((item, index) => (
                      <li key={index}>
                        {item.text}
                        {item.owner && <span className="muted"> · {item.owner}</span>}
                        {item.due && <span className="muted"> · {item.due}</span>}
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
              {notes.conclusions.length > 0 && (
                <section>
                  <h3>{t.notes.conclusions}</h3>
                  <ul>
                    {notes.conclusions.map((item, index) => (
                      <li key={index}>{item.text}</li>
                    ))}
                  </ul>
                </section>
              )}
              {notes.todos.length > 0 && (
                <section>
                  <h3>{t.notes.todos}</h3>
                  <ul>
                    {notes.todos.map((item, index) => (
                      <li key={index}>
                        {item.text}
                        {item.owner && <span className="muted"> · {item.owner}</span>}
                        {item.due && <span className="muted"> · {item.due}</span>}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {notes.terms.length > 0 && (
                <section>
                  <h3>{t.notes.terms}</h3>
                  <div className="term-row">
                    {notes.terms.map((term) => (
                      <span className="term" key={term.name}>
                        <b>{term.name}</b>
                        {term.note && <span>{term.note}</span>}
                      </span>
                    ))}
                  </div>
                </section>
              )}
            </article>
          ) : (
            <div className="live-empty">
              {active ? t.live.notesUpdating : t.live.noNotes}
            </div>
          )}
        </div>
      ) : (
        <div className="live-body">
          {lines.length === 0 && partials.length === 0 ? (
            <div className="live-empty">
              {active ? t.live.waitingSound : t.live.noTranscript}
            </div>
          ) : (
            <ol className="live-lines">
              {lines.map((line) => {
                const tag = tagOf(line);
                return (
                  <li key={line.id} className="live-line">
                    <span className="live-time">{clock(line.t)}</span>
                    <span className={`live-tag ${tag.tone}`}>
                      {room ? (
                        <Users size={11} />
                      ) : line.speaker === "me" ? (
                        <Mic2 size={11} />
                      ) : (
                        <Monitor size={11} />
                      )}
                      {tag.text}
                    </span>
                    <div className="live-text">
                      <p>{line.src}</p>
                      {line.dst && <p className="live-dst">{line.dst}</p>}
                    </div>
                  </li>
                );
              })}
              {partials.map((partial) => (
                <li
                  key={`partial-${partial.source}`}
                  className="live-line partial"
                >
                  <span className="live-time">{clock(partial.start)}</span>
                  <span
                    className={`live-tag ${
                      room || partial.source !== "mic" ? "them" : "me"
                    }`}
                  >
                    {room ? (
                      <Users size={11} />
                    ) : partial.source === "mic" ? (
                      <Mic2 size={11} />
                    ) : (
                      <Monitor size={11} />
                    )}
                    {room
                      ? t.live.speaking
                      : partial.source === "mic"
                        ? t.live.mic
                        : t.live.computer}
                  </span>
                  <div>
                    <p>
                      {partial.text}
                      <span className="live-caret" />
                    </p>
                    {partial.dst && <p className="live-dst">{partial.dst}</p>}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
        </>
      )}
    </section>
  );
}

/// 翻译控制条：两个方向各一行，待机和会中都摆在实时面板里。
function TranslationBar({
  active,
  translationOn,
  target,
  speakTarget,
  speakEnabled,
  systemLanguage,
  virtualMicReady,
  onTranslationChange,
  onTargetChange,
  onSpeakTargetChange,
  onToggleSpeak,
}: {
  active: boolean;
  translationOn: boolean;
  target: string;
  speakTarget: string;
  speakEnabled: boolean;
  systemLanguage: string;
  virtualMicReady: boolean;
  onTranslationChange: (enabled: boolean) => void;
  onTargetChange: (code: string) => void;
  onSpeakTargetChange: (code: string) => void;
  onToggleSpeak: (enabled: boolean) => void;
}) {
  const { t } = useI18n();
  const theirLanguage =
    speakTarget === "auto" ? counterpartLanguage(systemLanguage) : speakTarget;
  const notes: string[] = [];
  if (!virtualMicReady) {
    notes.push(t.live.virtualMicMissing);
  }
  if (sameSpokenLanguage(theirLanguage, systemLanguage)) {
    notes.push(t.live.sameLanguage);
  }
  if (active) {
    notes.push(t.live.midMeetingLanguage);
  }
  return (
    <section className="translate-bar" aria-label={t.live.translationAria}>
      <div className="translate-row">
        <span className="translate-what">
          <b>{t.live.theirSpeech}</b>
          <small>{t.live.toMyLanguage}</small>
        </span>
        <select
          className="translate-pick"
          aria-label={t.live.subtitleInto}
          value={target}
          onChange={(event) => onTargetChange(event.target.value)}
        >
          <option value="auto">
            {fill(t.live.followSystem, { lang: languageLabel(systemLanguage) })}
          </option>
          {LANGUAGES.map((language) => (
            <option key={language.code} value={language.code}>
              {language.label}
            </option>
          ))}
        </select>
        <label className="translate-switch">
          <input
            className="switch"
            type="checkbox"
            checked={translationOn}
            onChange={(event) => onTranslationChange(event.target.checked)}
          />
          <span>
            {translationOn ? t.live.subtitleTranslation : t.live.sourceOnly}
          </span>
        </label>
      </div>

      <div className="translate-row">
        <span className="translate-what">
          <b>{t.live.mySpeech}</b>
          <small>{t.live.holdRightOption}</small>
        </span>
        <select
          className="translate-pick"
          aria-label={t.live.interpretInto}
          value={speakTarget}
          onChange={(event) => onSpeakTargetChange(event.target.value)}
        >
          <option value="auto">
            {fill(t.live.autoWithLang, {
              lang: languageLabel(counterpartLanguage(systemLanguage)),
            })}
          </option>
          {LANGUAGES.map((language) => (
            <option key={language.code} value={language.code}>
              {language.label}
            </option>
          ))}
        </select>
        <label className={`translate-switch ${virtualMicReady ? "" : "off"}`}>
          <input
            className="switch"
            type="checkbox"
            checked={speakEnabled}
            disabled={!virtualMicReady}
            onChange={(event) => onToggleSpeak(event.target.checked)}
          />
          <span>
            {speakEnabled ? t.live.interpretOn : t.live.interpretOff}
          </span>
        </label>
      </div>

      {notes.map((note) => (
        <p className="translate-note" key={note}>
          {note}
        </p>
      ))}
    </section>
  );
}
