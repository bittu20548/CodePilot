import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { checkApiHealth, runAgent } from "./services/api";

type Message = {
  id: number;
  role: "user" | "assistant";
  content: string;
};

const workspaces = [
  "demo-project",
  "another-project",
  "codepilot-inspection",
];

const suggestions = [
  {
    icon: "✳",
    title: "Ask anything",
    description: "Explore ideas, knowledge and new topics.",
    prompt: "What are some interesting things I should know about artificial intelligence?",
  },
  {
    icon: "</>",
    title: "Write code",
    description: "Build something with your favorite technology.",
    prompt: "Show me how to build a REST API using Node.js and Express.",
  },
  {
    icon: "⌘",
    title: "Understand code",
    description: "Learn how code and technologies work.",
    prompt: "Explain how JavaScript promises work with practical examples.",
  },
  {
    icon: "⌕",
    title: "Explore a repository",
    description: "Understand architecture and improve projects.",
    prompt: "Analyze this repository and explain its architecture.",
  },
];

function getResponseText(payload: unknown): string {
  if (typeof payload === "string") return payload;

  if (payload && typeof payload === "object") {
    const data = payload as Record<string, unknown>;

    for (const key of [
      "answer",
      "finalAnswer",
      "response",
      "content",
      "message",
    ]) {
      if (typeof data[key] === "string") {
        return data[key] as string;
      }
    }

    if (data.data && typeof data.data === "object") {
      return getResponseText(data.data);
    }
  }

  return JSON.stringify(payload, null, 2);
}

function App() {
  const [workspace, setWorkspace] = useState("demo-project");
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const messageId = useRef(0);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const refreshHealth = useCallback(async () => {
    const healthy = await checkApiHealth();
    setApiOnline(healthy);
  }, []);

  useEffect(() => {
    const initialCheck = window.setTimeout(() => {
      void refreshHealth();
    }, 0);

    const interval = window.setInterval(() => {
      void refreshHealth();
    }, 15000);

    return () => {
      window.clearTimeout(initialCheck);
      window.clearInterval(interval);
    };
  }, [refreshHealth]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading]);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  async function handleSubmit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();

    const message = input.trim();
    if (!message || isLoading) return;

    setError("");
    setInput("");

    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }

    const userMessage: Message = {
      id: ++messageId.current,
      role: "user",
      content: message,
    };

    setMessages((current) => [...current, userMessage]);
    setIsLoading(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const payload = await runAgent(
        { message, workspace },
        controller.signal
      );

      const assistantMessage: Message = {
        id: ++messageId.current,
        role: "assistant",
        content: getResponseText(payload),
      };

      setMessages((current) => [...current, assistantMessage]);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;

      setError(
        err instanceof Error ? err.message : "Something went wrong."
      );
    } finally {
      abortRef.current = null;
      setIsLoading(false);
      textareaRef.current?.focus();
    }
  }

  function startNewChat() {
    abortRef.current?.abort();
    abortRef.current = null;
    setMessages([]);
    setError("");
    setInput("");
    setIsLoading(false);
    setSidebarOpen(false);
    textareaRef.current?.focus();
  }

  function stopGeneration() {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsLoading(false);
  }

  function handleSuggestionClick(prompt: string) {
    setInput(prompt);
    textareaRef.current?.focus();
  }

  async function copyMessage(content: string) {
    try {
      await navigator.clipboard.writeText(content);
    } catch {
      setError("Could not copy the response to clipboard.");
    }
  }

  return (
    <main className="app-shell">
      {sidebarOpen && (
        <button
          className="sidebar-backdrop"
          aria-label="Close sidebar"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside className={`sidebar ${sidebarOpen ? "sidebar-open" : ""}`}>
        <div className="sidebar-top">
          <div className="brand">
            <div className="brand-mark">
              <span>C</span>
            </div>
            <span className="brand-name">CodePilot</span>
            <span className="brand-version">AI</span>
          </div>

          <button
            className="icon-button sidebar-close"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close sidebar"
          >
            ×
          </button>

          <button className="new-chat-button" onClick={startNewChat}>
            <span className="new-chat-icon">＋</span>
            <span>New chat</span>
            <kbd>⌘ K</kbd>
          </button>
        </div>

        <div className="sidebar-content">
          <div className="sidebar-label">WORKSPACE</div>

          <div className="workspace-card">
            <div className="workspace-icon">⌘</div>
            <div className="workspace-details">
              <span className="workspace-name">Current project</span>
              <select
                aria-label="Select workspace"
                value={workspace}
                onChange={(event) => setWorkspace(event.target.value)}
                disabled={isLoading}
              >
                {workspaces.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>
            <span className="workspace-chevron">⌄</span>
          </div>

          <div className="sidebar-label sidebar-label-spaced">
            YOUR SPACE
          </div>

          <button className="sidebar-nav-item active" onClick={startNewChat}>
            <span>◷</span>
            <span>Chats</span>
          </button>

          <div className="sidebar-label sidebar-label-spaced">
            CAPABILITIES
          </div>

          <div className="capability-item">
            <span className="capability-icon">✳</span>
            <span>General AI</span>
          </div>
          <div className="capability-item">
            <span className="capability-icon">&lt;/&gt;</span>
            <span>Coding assistant</span>
          </div>
          <div className="capability-item">
            <span className="capability-icon">⌕</span>
            <span>Repository analysis</span>
          </div>
          <div className="capability-item">
            <span className="capability-icon">⚡</span>
            <span>Agent mode</span>
          </div>
        </div>

        <div className="sidebar-bottom">
          <div className="connection-card">
            <span
              className={`status-dot ${
                apiOnline === true
                  ? "online"
                  : apiOnline === false
                    ? "offline"
                    : "checking"
              }`}
            />
            <div className="connection-details">
              <span className="connection-title">CodePilot API</span>
              <span className="connection-status">
                {apiOnline === null
                  ? "Checking connection"
                  : apiOnline
                    ? "Connected"
                    : "Disconnected"}
              </span>
            </div>
            <button
              className="refresh-button"
              onClick={() => void refreshHealth()}
              aria-label="Refresh API status"
              title="Refresh connection"
            >
              ↻
            </button>
          </div>

          <div className="profile-row">
            <div className="profile-avatar">C</div>
            <div className="profile-details">
              <span>CodePilot</span>
              <small>Local workspace</small>
            </div>
            <span className="profile-menu">···</span>
          </div>
        </div>
      </aside>

      <section className="main-panel">
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="icon-button menu-button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open sidebar"
            >
              ☰
            </button>
            <div className="topbar-brand">CodePilot</div>
            <span className="topbar-divider">/</span>
            <span className="topbar-context">
              {messages.length > 0 ? "Conversation" : "New chat"}
            </span>
          </div>

          <div className="topbar-right">
            <span className="mode-indicator">
              <span className="mode-dot" />
              AI assistant
            </span>
            <button
              className="icon-button topbar-new-chat"
              onClick={startNewChat}
              title="New chat"
              aria-label="New chat"
            >
              ＋
            </button>
          </div>
        </header>

        <section className="chat-area">
          {messages.length === 0 ? (
            <div className="welcome">
              <div className="welcome-mark">
                <span>✳</span>
              </div>

              <div className="welcome-eyebrow">
                YOUR AI ASSISTANT & CODING PARTNER
              </div>

              <h1>
                What can I help
                <br />
                <span>you with today?</span>
              </h1>

              <p className="welcome-description">
                Ask questions, explore ideas, write code, or bring a
                repository. Let's figure it out together.
              </p>

              <div className="suggestion-grid">
                {suggestions.map((item) => (
                  <button
                    className="suggestion-card"
                    key={item.title}
                    onClick={() => handleSuggestionClick(item.prompt)}
                  >
                    <div className="suggestion-card-top">
                      <span className="suggestion-icon">{item.icon}</span>
                      <span className="suggestion-arrow">↗</span>
                    </div>
                    <span className="suggestion-title">{item.title}</span>
                    <span className="suggestion-description">
                      {item.description}
                    </span>
                  </button>
                ))}
              </div>

              <div className="welcome-footer">
                <span className="welcome-footer-line" />
                <span>ONE SPACE FOR THINKING AND BUILDING</span>
                <span className="welcome-footer-line" />
              </div>
            </div>
          ) : (
            <div className="messages">
              {messages.map((message) => (
                <article
                  className={`message message-${message.role}`}
                  key={message.id}
                >
                  {message.role === "assistant" ? (
                    <div className="assistant-avatar">✳</div>
                  ) : (
                    <div className="user-avatar">Y</div>
                  )}

                  <div className="message-body">
                    <div className="message-header">
                      <span className="message-author">
                        {message.role === "user" ? "You" : "CodePilot"}
                      </span>
                      {message.role === "assistant" && (
                        <button
                          className="copy-button"
                          onClick={() => void copyMessage(message.content)}
                          title="Copy response"
                        >
                          Copy
                        </button>
                      )}
                    </div>
                    <div className="message-content">{message.content}</div>
                  </div>
                </article>
              ))}

              {isLoading && (
                <div className="message message-assistant">
                  <div className="assistant-avatar">✳</div>
                  <div className="message-body">
                    <div className="message-header">
                      <span className="message-author">CodePilot</span>
                    </div>
                    <div className="thinking">
                      <span className="thinking-dots">
                        <i />
                        <i />
                        <i />
                      </span>
                      <span>Thinking...</span>
                    </div>
                  </div>
                </div>
              )}
              <div ref={bottomRef} />
            </div>
          )}
        </section>

        <footer className="composer-area">
          {error && (
            <div className="error-banner">
              <span>{error}</span>
              <button
                onClick={() => setError("")}
                aria-label="Dismiss error"
              >
                ×
              </button>
            </div>
          )}

          <form
            className="composer"
            onSubmit={(event) => void handleSubmit(event)}
          >
            <textarea
              ref={textareaRef}
              value={input}
              onChange={(event) => {
                setInput(event.target.value);
                event.target.style.height = "auto";
                event.target.style.height = `${Math.min(
                  event.target.scrollHeight,
                  180
                )}px`;
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
              placeholder="Message CodePilot..."
              rows={1}
              disabled={isLoading}
              aria-label="Message CodePilot"
            />

            <div className="composer-bottom">
              <div className="composer-tools">
                <span className="composer-workspace">
                  <span>⌘</span>
                  {workspace}
                </span>
                <span className="composer-hint">
                  <kbd>Enter</kbd> to send
                </span>
              </div>

              {isLoading ? (
                <button
                  className="send-button stop-button"
                  type="button"
                  onClick={stopGeneration}
                  aria-label="Stop response"
                  title="Stop generating"
                >
                  ■
                </button>
              ) : (
                <button
                  className="send-button"
                  type="submit"
                  disabled={!input.trim()}
                  aria-label="Send message"
                  title="Send message"
                >
                  ↑
                </button>
              )}
            </div>
          </form>

          <div className="disclaimer">
            CodePilot may make mistakes. Verify important information and
            review code changes.
          </div>
        </footer>
      </section>
    </main>
  );
}

export default App;
