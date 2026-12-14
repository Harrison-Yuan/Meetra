import { useEffect, useState } from "react";
import {
  NotebookText,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  Sparkles,
  Square,
  Star,
  Upload,
} from "lucide-react";
import { api } from "./api";
import {
  formatClock,
  formatDate,
  formatDuration,
  speakerLabel,
} from "./format";
import { fill, useI18n } from "./i18n";
import type {
  ActivePlayback,
  NoteTemplate,
  Session,
  SessionGroup,
  SessionSummary,
  TranscriptLine,
  VoiceInfo,
} from "./types";

type Filter =
  | { kind: "active" }
  | { kind: "group"; id: string }
  | { kind: "archived" };

interface Props {
  sessions: SessionSummary[];
  groups: SessionGroup[];
  templates: NoteTemplate[];
  selectedId: string | null;
  session: Session | null;
  loading: boolean;
  importing: boolean;
  exportPath: string | null;
  playback: ActivePlayback | null;
  onSelect: (id: string) => void;
  onRefresh: () => void;
  onReloadSession: () => void;
  onCreateDemo: () => void;
  onImport: () => void;
  onCancelImport: () => void;
  onExport: (format: string) => void;
  onReveal: (path: string) => void;
  onPlayLine: (line: TranscriptLine) => void;
  onStopPlay: () => void;
  onError: (message: string) => void;
  onMessage: (message: string) => void;
}

export function RecordsView({
  sessions,
  groups,
  templates,
  selectedId,
  session,
  loading,
  importing,
  exportPath,
  playback,
  onSelect,
  onRefresh,
  onReloadSession,
  onCreateDemo,
  onImport,
  onCancelImport,
  onExport,
  onReveal,
  onPlayLine,
  onStopPlay,
  onError,
  onMessage,
}: Props) {
  const { lang, t } = useI18n();
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<SessionSummary[] | null>(null);
  const [filter, setFilter] = useState<Filter>({ kind: "active" });
  const [addingGroup, setAddingGroup] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [voices, setVoices] = useState<VoiceInfo[]>([]);
  /** 声纹库里已有的名字（小写），决定「记住声纹」按钮是否已打勾。 */
  const [libraryNames, setLibraryNames] = useState<Set<string>>(new Set());

  // 搜索要看逐字稿与纪要，交给后台匹配。
  useEffect(() => {
    const text = query.trim();
    if (!text) {
      setMatches(null);
      return;
    }
    const timer = window.setTimeout(() => {
      api
        .searchSessions(text)
        .then(setMatches)
        .catch((reason) => onError(String(reason)));
    }, 250);
    return () => window.clearTimeout(timer);
    // onError 只是转发错误，不需要重新搜索。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  // 当前会议的发言人（有声音标号时才有内容），连同声纹库一起读：
  // 按钮要显示「记住声纹」还是「✓ 已记声纹」。
  useEffect(() => {
    if (!session) {
      setVoices([]);
      return;
    }
    let disposed = false;
    Promise.all([api.sessionVoices(session.id), api.voiceLibrary()])
      .then(([list, profiles]) => {
        if (disposed) return;
        setVoices(list);
        setLibraryNames(
          new Set(profiles.map((profile) => profile.name.trim().toLowerCase())),
        );
      })
      .catch(() => {
        if (!disposed) setVoices([]);
      });
    return () => {
      disposed = true;
    };
  }, [session]);

  const source = matches ?? sessions;
  const selectedSummary = sessions.find((item) => item.id === selectedId);
  const visible = source.filter((item) => {
    if (filter.kind === "archived") return item.archived;
    if (item.archived) return false;
    if (filter.kind === "group") return item.groupId === filter.id;
    return true;
  });

  const createGroup = async () => {
    const name = groupName.trim();
    if (!name) return;
    try {
      await api.createGroup(name);
      setGroupName("");
      setAddingGroup(false);
      onRefresh();
    } catch (reason) {
      onError(String(reason));
    }
  };

  const archive = async (archived: boolean) => {
    if (!session) return;
    try {
      await api.setSessionArchived(session.id, archived);
      onRefresh();
    } catch (reason) {
      onError(String(reason));
    }
  };

  const remove = async () => {
    if (!session) return;
    if (confirmDelete !== session.id) {
      setConfirmDelete(session.id);
      window.setTimeout(() => setConfirmDelete(null), 3000);
      return;
    }
    try {
      await api.deleteSession(session.id);
      setConfirmDelete(null);
      onRefresh();
    } catch (reason) {
      onError(String(reason));
    }
  };

  const moveGroup = async (groupId: string) => {
    if (!session) return;
    try {
      await api.moveSessionGroup(session.id, groupId || null);
      onRefresh();
    } catch (reason) {
      onError(String(reason));
    }
  };

  const setTemplate = async (templateId: string) => {
    if (!session) return;
    try {
      await api.setSessionTemplate(session.id, templateId);
      onReloadSession();
    } catch (reason) {
      onError(String(reason));
    }
  };

  const toggleStar = async (line: TranscriptLine) => {
    if (!session) return;
    try {
      await api.toggleLineStar(session.id, line.id);
      onReloadSession();
    } catch (reason) {
      onError(String(reason));
    }
  };

  const renameVoice = async (voice: number, name: string) => {
    if (!session) return;
    try {
      await api.renameSpeaker(session.id, voice, name);
      onReloadSession();
    } catch (reason) {
      onError(String(reason));
    }
  };

  /** 把这场会议里某个发言人的声纹记进跨会议声纹库；只存向量，不留录音。 */
  const rememberVoice = async (voice: VoiceInfo) => {
    if (!session) return;
    const name = (voice.name || voice.guess || "").trim();
    if (!voice.hasVector || !name) return;
    try {
      await api.enrollVoice(session.id, voice.voice, name);
      const profiles = await api.voiceLibrary();
      setLibraryNames(
        new Set(profiles.map((profile) => profile.name.trim().toLowerCase())),
      );
      onMessage(fill(t.records.voiceRememberedToast, { name }));
    } catch (reason) {
      onError(String(reason));
    }
  };

  const updateLine = async (lineId: string, src: string, dst: string | null) => {
    if (!session) return;
    try {
      await api.updateLineText(session.id, lineId, src, dst);
      onReloadSession();
    } catch (reason) {
      onError(String(reason));
    }
  };

  const deleteLine = async (lineId: string) => {
    if (!session) return;
    try {
      await api.deleteLine(session.id, lineId);
      onReloadSession();
    } catch (reason) {
      onError(String(reason));
    }
  };

  const saveUserNotes = async (notes: string) => {
    if (!session) return;
    try {
      await api.setUserNotes(session.id, notes);
      onReloadSession();
    } catch (reason) {
      onError(String(reason));
    }
  };

  const regenerateNotes = async () => {
    if (!session) return;
    try {
      await api.regenerateNotes(session.id);
    } catch (reason) {
      onError(String(reason));
    }
  };

  return (
    <div className="records">
      <header className="page-head">
        <div>
          <h1>
            <NotebookText size={20} />
            {t.records.title}
          </h1>
          <p className="muted">
            {sessions.length > 0
              ? fill(t.records.subtitleCount, { count: sessions.length })
              : t.records.subtitleEmpty}
          </p>
        </div>
        <div className="head-actions">
          <button className="ghost" onClick={onRefresh} disabled={loading}>
            <RefreshCw size={14} />
            {t.common.refresh}
          </button>
          {importing ? (
            <button className="ghost" onClick={onCancelImport}>
              {t.records.cancelImport}
            </button>
          ) : (
            <button className="ghost" onClick={onImport}>
              <Upload size={14} />
              {t.records.importMedia}
            </button>
          )}
          <button className="primary" onClick={onCreateDemo} disabled={loading}>
            <Sparkles size={14} />
            {t.records.importDemo}
          </button>
        </div>
      </header>

      {sessions.length === 0 ? (
        <section className="empty-card">
          <div className="empty-mark">译</div>
          <h2>{t.records.emptyTitle}</h2>
          <p className="muted">{t.records.emptyBody}</p>
          <div className="button-row centered">
            {importing ? (
              <button className="ghost" onClick={onCancelImport}>
                {t.records.cancelImport}
              </button>
            ) : (
              <button className="primary" onClick={onImport}>
                <Upload size={14} />
                {t.records.importMedia}
              </button>
            )}
            <button className="ghost" onClick={onCreateDemo}>
              <Sparkles size={14} />
              {t.records.createDemo}
            </button>
          </div>
        </section>
      ) : (
        <div className="records-body">
          <aside className="session-list">
            <input
              className="search-input"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t.records.searchPlaceholder}
              spellCheck={false}
            />

            <div className="filter-row">
              <button
                className={`chip ${filter.kind === "active" ? "on" : ""}`}
                onClick={() => setFilter({ kind: "active" })}
              >
                {t.records.all}
              </button>
              {groups.map((group) => (
                <button
                  key={group.id}
                  className={`chip ${
                    filter.kind === "group" && filter.id === group.id
                      ? "on"
                      : ""
                  }`}
                  onClick={() => setFilter({ kind: "group", id: group.id })}
                >
                  {group.name}
                </button>
              ))}
              <button
                className={`chip ${filter.kind === "archived" ? "on" : ""}`}
                onClick={() => setFilter({ kind: "archived" })}
              >
                {t.records.archived}
              </button>
              <button
                className="chip add"
                onClick={() => setAddingGroup((open) => !open)}
              >
                {t.records.addGroup}
              </button>
            </div>

            {addingGroup && (
              <div className="group-add">
                <input
                  value={groupName}
                  onChange={(event) => setGroupName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void createGroup();
                    if (event.key === "Escape") setAddingGroup(false);
                  }}
                  placeholder={t.records.groupPlaceholder}
                  autoFocus
                />
              </div>
            )}

            {visible.length === 0 ? (
              <p className="muted list-empty">
                {matches ? t.records.noMatches : t.records.noSessions}
              </p>
            ) : (
              visible.map((item) => (
                <button
                  key={item.id}
                  className={`session-card ${item.id === selectedId ? "selected" : ""}`}
                  onClick={() => onSelect(item.id)}
                >
                  <span className="session-title">{item.displayTitle}</span>
                  <span className="session-meta">
                    {formatDate(item.startedAt, lang)} ·{" "}
                    {formatDuration(item.durationSeconds, lang)}
                  </span>
                  <span className="session-badges">
                    <span className="pill">
                      {fill(t.common.lines, { count: item.lineCount })}
                    </span>
                    {item.starredCount > 0 && (
                      <span className="pill warn">
                        <Star size={10} fill="currentColor" />
                        {item.starredCount}
                      </span>
                    )}
                    {item.hasNotes && (
                      <span className="pill indigo">{t.records.hasNotes}</span>
                    )}
                    {item.hasAudio && (
                      <span className="pill green">{t.records.hasAudio}</span>
                    )}
                    {item.archived && (
                      <span className="pill">{t.records.archived}</span>
                    )}
                    {item.groupId && (
                      <span className="pill">
                        {groups.find((group) => group.id === item.groupId)
                          ?.name ?? t.records.group}
                      </span>
                    )}
                  </span>
                </button>
              ))
            )}
          </aside>

          <section className="session-detail">
            {!session ? (
              <div className="detail-placeholder">
                <p className="muted">
                  {loading ? t.common.reading : t.records.selectSession}
                </p>
              </div>
            ) : (
              <SessionDetail
                session={session}
                groups={groups}
                templates={templates}
                voices={voices}
                libraryNames={libraryNames}
                groupId={selectedSummary?.groupId ?? null}
                archived={selectedSummary?.archived ?? false}
                exportPath={exportPath}
                playback={playback}
                confirmDelete={confirmDelete === session.id}
                onExport={onExport}
                onReveal={onReveal}
                onPlayLine={onPlayLine}
                onStopPlay={onStopPlay}
                onArchive={() =>
                  void archive(!(selectedSummary?.archived ?? false))
                }
                onDelete={() => void remove()}
                onMoveGroup={(groupId) => void moveGroup(groupId)}
                onSetTemplate={(templateId) => void setTemplate(templateId)}
                onToggleStar={(line) => void toggleStar(line)}
                onRenameVoice={(voice, name) => void renameVoice(voice, name)}
                onRememberVoice={(voice) => void rememberVoice(voice)}
                onUpdateLine={updateLine}
                onDeleteLine={deleteLine}
                onSaveUserNotes={saveUserNotes}
                onRegenerateNotes={regenerateNotes}
              />
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function SessionDetail({
  session,
  groups,
  templates,
  voices,
  libraryNames,
  groupId,
  archived,
  exportPath,
  playback,
  confirmDelete,
  onExport,
  onReveal,
  onPlayLine,
  onStopPlay,
  onArchive,
  onDelete,
  onMoveGroup,
  onSetTemplate,
  onToggleStar,
  onRenameVoice,
  onRememberVoice,
  onUpdateLine,
  onDeleteLine,
  onSaveUserNotes,
  onRegenerateNotes,
}: {
  session: Session;
  groups: SessionGroup[];
  templates: NoteTemplate[];
  voices: VoiceInfo[];
  /** 声纹库里已有的名字（小写）。 */
  libraryNames: Set<string>;
  groupId: string | null;
  archived: boolean;
  exportPath: string | null;
  playback: ActivePlayback | null;
  confirmDelete: boolean;
  onExport: (format: string) => void;
  onReveal: (path: string) => void;
  onPlayLine: (line: TranscriptLine) => void;
  onStopPlay: () => void;
  onArchive: () => void;
  onDelete: () => void;
  onMoveGroup: (groupId: string) => void;
  onSetTemplate: (templateId: string) => void;
  onToggleStar: (line: TranscriptLine) => void;
  onRenameVoice: (voice: number, name: string) => void;
  onRememberVoice: (voice: VoiceInfo) => void;
  onUpdateLine: (lineId: string, src: string, dst: string | null) => Promise<void>;
  onDeleteLine: (lineId: string) => Promise<void>;
  onSaveUserNotes: (notes: string) => Promise<void>;
  onRegenerateNotes: () => Promise<void>;
}) {
  const { lang, t } = useI18n();
  const notes = session.notes;
  const conclusions = notes?.conclusions ?? [];
  const todos = notes?.todos ?? [];
  const terms = notes?.terms ?? [];
  const sections = notes?.sections ?? [];
  const [draftTemplate, setDraftTemplate] = useState("");
  const [editing, setEditing] = useState<{
    id: string;
    src: string;
    dst: string;
  } | null>(null);
  const [confirmLine, setConfirmLine] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState(session.userNotes ?? "");
  const [savingNotes, setSavingNotes] = useState(false);
  const [regenerating, setRegenerating] = useState(false);

  // 切换会议或后台重新载入后，草稿跟着最新内容走。
  useEffect(() => {
    setEditing(null);
    setConfirmLine(null);
    setNotesDraft(session.userNotes ?? "");
  }, [session.id, session.userNotes]);

  const saveLine = async () => {
    if (!editing) return;
    const src = editing.src.trim();
    if (!src) return;
    const dst = editing.dst.trim();
    await onUpdateLine(editing.id, src, dst || null);
    setEditing(null);
  };

  const removeLine = async (lineId: string) => {
    if (confirmLine !== lineId) {
      setConfirmLine(lineId);
      window.setTimeout(
        () => setConfirmLine((current) => (current === lineId ? null : current)),
        3000,
      );
      return;
    }
    await onDeleteLine(lineId);
    setConfirmLine(null);
    setEditing(null);
  };

  const saveNotes = async () => {
    setSavingNotes(true);
    try {
      await onSaveUserNotes(notesDraft);
    } finally {
      setSavingNotes(false);
    }
  };

  const regenerate = async () => {
    setRegenerating(true);
    try {
      await onRegenerateNotes();
    } finally {
      window.setTimeout(() => setRegenerating(false), 3000);
    }
  };

  const notesSaved =
    notesDraft.trim() === (session.userNotes ?? "").trim();

  return (
    <div className="detail-scroll">
      <header className="detail-head">
        <div>
          <h2>{session.title}</h2>
          <p className="muted">
            {formatDate(session.startedAt, lang)}
            {session.endedAt ? ` – ${formatDate(session.endedAt, lang)}` : ""}
          </p>
        </div>
        <div className="detail-stats">
          <span className="pill">
            {fill(t.common.lines, { count: session.lines.length })}
          </span>
          {session.hasAudio && (
            <span className="pill green">{t.records.localAudio}</span>
          )}
        </div>
      </header>

      <div className="detail-actions">
        <select
          value={groupId ?? ""}
          onChange={(event) => onMoveGroup(event.target.value)}
          title={t.records.moveToGroup}
        >
          <option value="">{t.records.ungrouped}</option>
          {groups.map((group) => (
            <option key={group.id} value={group.id}>
              {group.name}
            </option>
          ))}
        </select>

        <select
          value={draftTemplate || session.templateId || ""}
          onChange={(event) => {
            setDraftTemplate(event.target.value);
            onSetTemplate(event.target.value);
          }}
          title={t.records.templateTitle}
        >
          <option value="" disabled>
            {t.records.chooseTemplate}
          </option>
          {templates.map((template) => (
            <option key={template.id} value={template.id}>
              {template.category
                ? `${template.category} · ${template.name}`
                : template.name}
            </option>
          ))}
        </select>

        <button className="ghost small" onClick={onArchive}>
          {archived ? t.records.restore : t.records.archive}
        </button>
        <button
          className={`ghost small ${confirmDelete ? "danger" : ""}`}
          onClick={onDelete}
        >
          {confirmDelete ? t.records.permanentDelete : t.common.delete}
        </button>
      </div>

      <div className="export-row">
        <button className="ghost small" onClick={() => onExport("md")}>
          {t.result.exportMarkdown}
        </button>
        <button className="ghost small" onClick={() => onExport("html")}>
          {t.records.sharePage}
        </button>
        <button className="ghost small" onClick={() => onExport("txt")}>
          {t.records.plainText}
        </button>
        <button className="ghost small" onClick={() => onExport("srt")}>
          {t.records.bilingualSubtitle}
        </button>
        <button className="ghost small" onClick={() => onExport("vtt")}>
          WebVTT
        </button>
      </div>

      {exportPath && (
        <div className="export-note">
          <span className="mono">{exportPath}</span>
          <button className="ghost small" onClick={() => onReveal(exportPath)}>
            {t.records.revealFinder}
          </button>
        </div>
      )}

      {voices.length > 0 && (
        <article className="notes-card">
          <div className="notes-head">
            <h3>{t.records.speakers}</h3>
            <span className="muted">
              {fill(t.records.voiceCount, { count: voices.length })}
            </span>
          </div>
          <div className="voice-list">
            {voices.map((voice) => {
              const name = (voice.name || voice.guess || "").trim();
              const enrolled =
                name.length > 0 && libraryNames.has(name.toLowerCase());
              return (
                <div className="voice-row" key={voice.voice}>
                  <span className="speaker">
                    {voice.number
                      ? fill(t.common.speakerN, { number: voice.number })
                      : t.records.unnumbered}
                  </span>
                  <span className="muted">
                    {fill(t.common.lines, { count: voice.lines })}
                    {!voice.name && voice.guess
                      ? ` · ${fill(t.records.aiGuess, { name: voice.guess })}`
                      : ""}
                  </span>
                  <VoiceNameInput
                    value={voice.name}
                    placeholder={
                      voice.guess ??
                      fill(t.records.voiceNumber, { number: voice.voice })
                    }
                    onSave={(next) => onRenameVoice(voice.voice, next)}
                  />
                  <button
                    className="ghost small"
                    disabled={!voice.hasVector || !name}
                    title={
                      voice.hasVector
                        ? t.records.rememberVoiceHint
                        : t.records.rememberVoiceNoVector
                    }
                    onClick={() => onRememberVoice(voice)}
                  >
                    {enrolled
                      ? t.records.voiceRemembered
                      : t.records.rememberVoice}
                  </button>
                </div>
              );
            })}
          </div>
        </article>
      )}

      <article className="notes-card">
        <div className="notes-head">
          <h3>{t.records.myNotes}</h3>
          <span className="muted">{t.records.myNotesHint}</span>
        </div>
        <textarea
          className="user-notes"
          value={notesDraft}
          onChange={(event) => setNotesDraft(event.target.value)}
          placeholder={t.records.myNotesPlaceholder}
          rows={3}
          spellCheck={false}
        />
        <div className="button-row notes-actions">
          <button
            className="primary"
            onClick={() => void saveNotes()}
            disabled={savingNotes || notesSaved}
          >
            {savingNotes ? t.common.saving : t.records.saveNotes}
          </button>
          <button
            className="ghost"
            onClick={() => void regenerate()}
            disabled={regenerating || session.lines.length === 0}
            title={
              session.lines.length === 0
                ? t.records.noTranscriptHint
                : t.records.regenerateHint
            }
          >
            {regenerating ? t.records.regenerating : t.records.regenerate}
          </button>
        </div>
      </article>

      {notes ? (
        <article className="notes-card">
          <div className="notes-head">
            <h3>{notes.title ?? t.records.meetingNotes}</h3>
            {notes.final && (
              <span className="pill green">{t.records.finalVersion}</span>
            )}
          </div>
          {notes.summary && <p className="summary">{notes.summary}</p>}

          {sections.map((section) => (
            <div className="notes-block" key={section.key}>
              <h4>{section.title}</h4>
              <ul
                className={
                  section.style === "todo" ? "todo-list" : "check-list"
                }
              >
                {section.items.map((item, index) => (
                  <li key={`${section.key}-${index}`}>
                    <span className="check">
                      {section.style === "warn"
                        ? "!"
                        : section.style === "todo"
                          ? "·"
                          : "✓"}
                    </span>
                    <span>{item.text}</span>
                    {item.owner && <span className="pill">{item.owner}</span>}
                    {item.due && <span className="pill warn">{item.due}</span>}
                  </li>
                ))}
              </ul>
            </div>
          ))}

          {conclusions.length > 0 && (
            <div className="notes-block">
              <h4>{t.records.decisionsMade}</h4>
              <ul className="check-list">
                {conclusions.map((item, index) => (
                  <li key={`c-${index}`}>
                    <span className="check">✓</span>
                    <span>{item.text}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {todos.length > 0 && (
            <div className="notes-block">
              <h4>{t.records.actionItems}</h4>
              <ul className="todo-list">
                {todos.map((item, index) => (
                  <li key={`t-${index}`} className={item.done ? "done" : ""}>
                    <span className="todo-box">{item.done ? "✓" : ""}</span>
                    <span>{item.text}</span>
                    {item.owner && <span className="pill">{item.owner}</span>}
                    {item.due && <span className="pill warn">{item.due}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {terms.length > 0 && (
            <div className="notes-block">
              <h4>{t.notes.terms}</h4>
              <div className="term-row">
                {terms.map((term) => (
                  <span className="term" key={term.name}>
                    <b>{term.name}</b>
                    {term.note && <span>{term.note}</span>}
                  </span>
                ))}
              </div>
            </div>
          )}
        </article>
      ) : (
        <article className="notes-card empty-note">
          <h3>{t.records.noNotesTitle}</h3>
          <p className="muted">{t.records.noNotesBody}</p>
        </article>
      )}

      <article className="transcript-card">
        <div className="transcript-head">
          <h3>{t.records.transcript}</h3>
          <span className="muted">
            {fill(t.common.lines, { count: session.lines.length })}
          </span>
        </div>
        {session.lines.length === 0 ? (
          <p className="muted">{t.records.noSpeech}</p>
        ) : (
          <ol className="lines">
            {session.lines.map((line) => {
              const active = playback?.lineId === line.id;
              const percent =
                active && playback && playback.durationSeconds > 0
                  ? Math.min(
                      100,
                      (playback.positionSeconds / playback.durationSeconds) * 100,
                    )
                  : 0;
              return (
                <li key={line.id} className={line.starred ? "starred" : ""}>
                  <div className="line-rail">
                    {session.hasAudio ? (
                      <button
                        className={`line-play ${active ? "on" : ""}`}
                        title={
                          active
                            ? playback?.paused
                              ? t.records.resumePlayback
                              : t.records.pausePlayback
                            : t.records.playFromHere
                        }
                        onClick={() => onPlayLine(line)}
                      >
                        {active ? (
                          playback?.paused ? (
                            <Play size={10} />
                          ) : (
                            <Pause size={10} />
                          )
                        ) : (
                          <Play size={10} />
                        )}
                      </button>
                    ) : null}
                    <span className="clock">{formatClock(line.t)}</span>
                    <span
                      className={`speaker ${line.speaker === "me" ? "me" : ""}`}
                    >
                      {speakerLabel(line, session, t)}
                    </span>
                    <button
                      className={`line-star ${line.starred ? "on" : ""}`}
                      title={line.starred ? t.records.unstar : t.records.star}
                      onClick={() => onToggleStar(line)}
                    >
                      <Star
                        size={13}
                        fill={line.starred ? "currentColor" : "none"}
                      />
                    </button>
                    <button
                      className="line-star"
                      title={t.records.editLine}
                      onClick={() => {
                        setEditing({
                          id: line.id,
                          src: line.src,
                          dst: line.dst ?? "",
                        });
                        setConfirmLine(null);
                      }}
                    >
                      <Pencil size={12} />
                    </button>
                  </div>
                  {editing?.id === line.id ? (
                    <div className="line-editor">
                      <textarea
                        className="line-edit-src"
                        value={editing.src}
                        rows={2}
                        autoFocus
                        spellCheck={false}
                        onChange={(event) =>
                          setEditing({ ...editing, src: event.target.value })
                        }
                        onKeyDown={(event) => {
                          if (event.key === "Escape") setEditing(null);
                          if (
                            event.key === "Enter" &&
                            (event.metaKey || event.ctrlKey)
                          ) {
                            event.preventDefault();
                            void saveLine();
                          }
                        }}
                      />
                      <textarea
                        className="line-edit-dst"
                        value={editing.dst}
                        rows={2}
                        placeholder={t.records.translationPlaceholder}
                        spellCheck={false}
                        onChange={(event) =>
                          setEditing({ ...editing, dst: event.target.value })
                        }
                      />
                      <div className="button-row">
                        <button
                          className="primary"
                          onClick={() => void saveLine()}
                          disabled={!editing.src.trim()}
                        >
                          {t.common.save}
                        </button>
                        <button
                          className="ghost"
                          onClick={() => setEditing(null)}
                        >
                          {t.common.cancel}
                        </button>
                        <button
                          className={`ghost ${
                            confirmLine === line.id ? "danger" : ""
                          }`}
                          onClick={() => void removeLine(line.id)}
                        >
                          {confirmLine === line.id
                            ? t.records.confirmDelete
                            : t.records.deleteLine}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="line-text">
                      <p className="src">{line.src}</p>
                      {line.dst && <p className="dst">{line.dst}</p>}
                      {line.fixes && line.fixes.length > 0 && (
                        <span className="pill indigo">{t.records.glossaryFixed}</span>
                      )}
                      {active && playback && (
                        <div className="line-progress">
                          <span className="track">
                            <span
                              className="fill"
                              style={{ width: `${percent}%` }}
                            />
                          </span>
                          <span className="clock">
                            {formatClock(playback.positionSeconds)} /{" "}
                            {formatClock(playback.durationSeconds)}
                          </span>
                          <button
                            className="line-stop"
                            title={t.records.stopPlayback}
                            onClick={onStopPlay}
                          >
                            <Square size={10} />
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </article>
    </div>
  );
}

function VoiceNameInput({
  value,
  placeholder,
  onSave,
}: {
  value: string;
  placeholder: string;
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
      placeholder={placeholder}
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
