import { useEffect, useRef, useState, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import ChatMessage from "./ChatMessage";
import ChatInput from "./ChatInput";

interface ToolExec {
  id: string;
  name: string;
  input: string;
  result?: string;
  status: "running" | "done" | "error";
}

interface Message {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  tools: ToolExec[];
  streaming: boolean;
}

let msgCounter = 0;
function nextId() {
  return `msg-${++msgCounter}`;
}

export default function ChatView() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [model, setModel] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  // Load current model on mount
  useEffect(() => {
    invoke<string>("get_model").then(setModel);
  }, []);

  // Auto-scroll
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  // Listen for streaming events
  useEffect(() => {
    const unlisteners: Promise<() => void>[] = [];

    unlisteners.push(
      listen<{ text: string }>("chat:text-delta", (event) => {
        setMessages((prev) => {
          const last = prev[prev.length - 1];
          if (last && last.role === "assistant" && last.streaming) {
            return [
              ...prev.slice(0, -1),
              { ...last, content: last.content + event.payload.text },
            ];
          }
          return prev;
        });
      })
    );

    unlisteners.push(
      listen<{ id: string; name: string }>("chat:tool-start", (event) => {
        setMessages((prev) => {
          const last = prev[prev.length - 1];
          if (last && last.role === "assistant" && last.streaming) {
            return [
              ...prev.slice(0, -1),
              {
                ...last,
                tools: [
                  ...last.tools,
                  {
                    id: event.payload.id,
                    name: event.payload.name,
                    input: "",
                    status: "running" as const,
                  },
                ],
              },
            ];
          }
          return prev;
        });
      })
    );

    unlisteners.push(
      listen<{ id: string; name: string; input: any }>(
        "chat:tool-exec",
        (event) => {
          setMessages((prev) => {
            const last = prev[prev.length - 1];
            if (!last || last.role !== "assistant") return prev;
            return [
              ...prev.slice(0, -1),
              {
                ...last,
                tools: last.tools.map((t) =>
                  t.id === event.payload.id
                    ? {
                        ...t,
                        input:
                          typeof event.payload.input === "string"
                            ? event.payload.input
                            : JSON.stringify(event.payload.input, null, 2),
                      }
                    : t
                ),
              },
            ];
          });
        }
      )
    );

    unlisteners.push(
      listen<{ id: string; name: string; result: string }>(
        "chat:tool-result",
        (event) => {
          setMessages((prev) => {
            const last = prev[prev.length - 1];
            if (!last || last.role !== "assistant") return prev;

            // Mark tool done, then add a new streaming assistant message for the next response
            const updatedTools = last.tools.map((t) =>
              t.id === event.payload.id
                ? { ...t, result: event.payload.result, status: "done" as const }
                : t
            );

            const updatedLast = {
              ...last,
              tools: updatedTools,
              streaming: false,
            };

            // Add a new assistant message for the continuation
            return [
              ...prev.slice(0, -1),
              updatedLast,
              {
                id: nextId(),
                role: "assistant" as const,
                content: "",
                tools: [],
                streaming: true,
              },
            ];
          });
        }
      )
    );

    unlisteners.push(
      listen("chat:turn-done", () => {
        setMessages((prev) => {
          // Mark last message as not streaming, remove if empty
          const last = prev[prev.length - 1];
          if (
            last &&
            last.role === "assistant" &&
            last.streaming &&
            !last.content &&
            last.tools.length === 0
          ) {
            return prev.slice(0, -1);
          }
          if (last && last.streaming) {
            return [
              ...prev.slice(0, -1),
              { ...last, streaming: false },
            ];
          }
          return prev;
        });
        setBusy(false);
      })
    );

    unlisteners.push(
      listen<{ error: string }>("chat:error", (event) => {
        setMessages((prev) => [
          ...prev.filter((m) => !(m.role === "assistant" && m.streaming && !m.content)),
          {
            id: nextId(),
            role: "system",
            content: `Error: ${event.payload.error}`,
            tools: [],
            streaming: false,
          },
        ]);
        setBusy(false);
      })
    );

    return () => {
      unlisteners.forEach((p) => p.then((fn) => fn()));
    };
  }, []);

  const handleSend = useCallback(
    async (message: string) => {
      // Add user message
      setMessages((prev) => [
        ...prev,
        {
          id: nextId(),
          role: "user",
          content: message,
          tools: [],
          streaming: false,
        },
        {
          id: nextId(),
          role: "assistant",
          content: "",
          tools: [],
          streaming: true,
        },
      ]);

      setBusy(true);

      try {
        await invoke("send_message", { message });
      } catch (err) {
        setMessages((prev) => [
          ...prev.filter(
            (m) =>
              !(m.role === "assistant" && m.streaming && !m.content)
          ),
          {
            id: nextId(),
            role: "system",
            content: `Error: ${err}`,
            tools: [],
            streaming: false,
          },
        ]);
        setBusy(false);
      }
    },
    []
  );

  const handleModelChange = useCallback(
    async (e: React.ChangeEvent<HTMLSelectElement>) => {
      const newModel = e.target.value;
      setModel(newModel);
      await invoke("set_model", { model: newModel });
    },
    []
  );

  const handleClear = useCallback(async () => {
    setMessages([]);
    await invoke("clear_conversation");
  }, []);

  return (
    <div className="chat-panel">
      <div className="chat-header">
        <div className="chat-header-left">
          <h2>FlashForge</h2>
        </div>
        <div className="chat-header-right">
          <select
            className="model-select"
            value={model}
            onChange={handleModelChange}
          >
            <option value="sonnet">Sonnet</option>
            <option value="opus">Opus</option>
            <option value="haiku">Haiku</option>
          </select>
          <button className="btn btn-sm btn-secondary" onClick={handleClear}>
            Clear
          </button>
        </div>
      </div>

      <div className="chat-messages" ref={scrollRef}>
        {messages.length === 0 && (
          <div className="chat-empty">
            <div className="chat-empty-icon">FF</div>
            <h3>FlashForge</h3>
            <p>
              Describe the firmware you want to build. FlashForge will generate,
              compile, and flash it to your device.
            </p>
            <div className="chat-empty-examples">
              <button
                className="example-chip"
                onClick={() =>
                  handleSend(
                    "Create an ESP32 blink sketch that toggles the built-in LED every 500ms"
                  )
                }
              >
                ESP32 blink sketch
              </button>
              <button
                className="example-chip"
                onClick={() =>
                  handleSend(
                    "Write an Arduino Uno program that reads a temperature sensor on A0 and prints to serial"
                  )
                }
              >
                Arduino temp sensor
              </button>
              <button
                className="example-chip"
                onClick={() =>
                  handleSend(
                    "Create a PlatformIO project for an ESP32-S3 with WiFi AP mode and a simple web server"
                  )
                }
              >
                ESP32-S3 web server
              </button>
            </div>
          </div>
        )}

        {messages.map((msg) => (
          <ChatMessage
            key={msg.id}
            role={msg.role}
            content={msg.content}
            tools={msg.tools}
            streaming={msg.streaming}
          />
        ))}
      </div>

      <ChatInput onSend={handleSend} disabled={busy} />
    </div>
  );
}
