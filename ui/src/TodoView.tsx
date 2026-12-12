import { useEffect, useState } from "react";
import { CalendarDays, Check, ListTodo, RefreshCw } from "lucide-react";
import { api } from "./api";
import { formatDate } from "./format";
import { fill, useI18n } from "./i18n";
import type { TodoEntry } from "./types";

interface Props {
  onError: (message: string) => void;
  onMessage: (message: string) => void;
  onOpenSession: (id: string) => void;
}

export function TodoView({ onError, onMessage, onOpenSession }: Props) {
  const { lang, t } = useI18n();
  const [todos, setTodos] = useState<TodoEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [onlyOpen, setOnlyOpen] = useState(true);
  const [exported, setExported] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      setTodos(await api.listTodos());
    } catch (reason) {
      onError(String(reason));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // 只在进入页面时加载一次；刷新按钮和勾选会自己更新。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = async (entry: TodoEntry) => {
    try {
      await api.setTodoDone(entry.sessionId, entry.index, !entry.done);
      setTodos((previous) =>
        previous.map((item) =>
          item.sessionId === entry.sessionId && item.index === entry.index
            ? { ...item, done: !entry.done }
            : item,
        ),
      );
    } catch (reason) {
      onError(String(reason));
    }
  };

  const exportIcs = async () => {
    try {
      const result = await api.exportTodos();
      setExported(result.path);
      onMessage(t.todos.exported);
    } catch (reason) {
      onError(String(reason));
    }
  };

  const visible = onlyOpen ? todos.filter((entry) => !entry.done) : todos;
  const openCount = todos.filter((entry) => !entry.done).length;

  return (
    <div className="todos">
      <header className="page-head">
        <div>
          <h1>
            <ListTodo size={20} />
            {t.todos.title}
          </h1>
          <p className="muted">
            {todos.length > 0
              ? fill(t.todos.summary, {
                  open: openCount,
                  total: todos.length,
                })
              : t.todos.emptySummary}
          </p>
        </div>
        <div className="head-actions">
          <div
            className="segmented"
            role="tablist"
            aria-label={t.todos.filterLabel}
          >
            <button
              className={onlyOpen ? "active" : ""}
              role="tab"
              aria-selected={onlyOpen}
              onClick={() => setOnlyOpen(true)}
            >
              {t.todos.open}
            </button>
            <button
              className={!onlyOpen ? "active" : ""}
              role="tab"
              aria-selected={!onlyOpen}
              onClick={() => setOnlyOpen(false)}
            >
              {t.todos.all}
            </button>
          </div>
          <button className="ghost" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={14} />
            {t.common.refresh}
          </button>
          <button className="primary" onClick={() => void exportIcs()} disabled={openCount === 0}>
            <CalendarDays size={14} />
            {t.todos.exportCalendar}
          </button>
        </div>
      </header>

      {exported && (
        <div className="export-note">
          <span className="mono">{exported}</span>
          <button
            className="ghost small"
            onClick={() =>
              api.revealPath(exported).catch((reason) => onError(String(reason)))
            }
          >
            {t.todos.revealFinder}
          </button>
        </div>
      )}

      {visible.length === 0 ? (
        <section className="empty-card">
          <div className="empty-mark">
            <Check size={22} />
          </div>
          <h2>
            {todos.length === 0 ? t.todos.emptyTitle : t.todos.allDone}
          </h2>
          <p className="muted">
            {todos.length === 0 ? t.todos.emptyBody : t.todos.allDoneBody}
          </p>
        </section>
      ) : (
        <ul className="todo-center">
          {visible.map((entry) => (
            <li
              key={`${entry.sessionId}-${entry.index}`}
              className={entry.done ? "done" : ""}
            >
              <button
                className={`todo-toggle ${entry.done ? "on" : ""}`}
                onClick={() => void toggle(entry)}
                title={entry.done ? t.todos.markOpen : t.todos.markDone}
              >
                {entry.done ? <Check size={12} strokeWidth={3} /> : ""}
              </button>
              <div className="todo-body">
                <p className="todo-text">{entry.text}</p>
                <div className="todo-meta">
                  {entry.owner && <span className="pill">{entry.owner}</span>}
                  {entry.due && (
                    <span className="pill warn">
                      {fill(t.todos.due, { due: entry.due })}
                    </span>
                  )}
                  <button
                    className="link-button"
                    onClick={() => onOpenSession(entry.sessionId)}
                    title={t.todos.openSession}
                  >
                    {entry.sessionTitle} · {formatDate(entry.startedAt, lang)}
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
