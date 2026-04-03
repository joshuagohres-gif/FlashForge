import React, { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import ChatMessage from "./ChatMessage";

interface ToolExec {
  id: string;
  name: string;
  input: string;
  result?: string;
  status: "running" | "done" | "error";
}

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  tools?: ToolExec[];
  streaming?: boolean;
}

interface PcbChatViewProps {
  workingDir: string;
  onSpecUpdated?: () => void;
}

export default function PcbChatView({ workingDir, onSpecUpdated }: PcbChatViewProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [model, setModel] = useState("sonnet");
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const activeToolsRef = useRef<Map<string, string>>(new Map());

  // Scroll to bottom whenever messages update
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  // Sync working dir into pcb bridge
  useEffect(() => {
    invoke("set_pcb_working_dir", { dir: workingDir }).catch(() => {});
  }, [workingDir]);

  // Sync model into pcb bridge
  useEffect(() => {
    invoke("set_pcb_model", { model }).catch(() => {});
  }, [model]);

  // Event listeners
  useEffect(() => {
    const unsubs: Promise<() => void>[] = [];

    // Streaming text delta
    unsubs.push(
      listen<{ text: string }>("pcb:text-delta", (ev) => {
        setMessages((prev) => {
          const last = prev[prev.length - 1];
          if (last?.role === "assistant" && last.streaming) {
            return [
              ...prev.slice(0, -1),
              { ...last, content: last.content + ev.payload.text },
            ];
          }
          return [
            ...prev,
            {
              id: `a-${Date.now()}`,
              role: "assistant",
              content: ev.payload.text,
              streaming: true,
            },
          ];
        });
      })
    );

    // Tool use start
    unsubs.push(
      listen<{ name: string; input: string }>("pcb:tool-use", (ev) => {
        const toolId = `tool-${Date.now()}-${Math.random()}`;
        activeToolsRef.current.set(ev.payload.name, toolId);
        setMessages((prev) => {
          const last = prev[prev.length - 1];
          const newTool: ToolExec = {
            id: toolId,
            name: ev.payload.name,
            input: ev.payload.input,
            status: "running",
          };
          if (last?.role === "assistant") {
            return [
              ...prev.slice(0, -1),
              { ...last, tools: [...(last.tools ?? []), newTool] },
            ];
          }
          return [
            ...prev,
            { id: `a-${Date.now()}`, role: "assistant", content: "", tools: [newTool] },
          ];
        });
      })
    );

    // Tool result
    unsubs.push(
      listen<{ name: string; result: string }>("pcb:tool-result", (ev) => {
        const toolId = activeToolsRef.current.get(ev.payload.name);
        setMessages((prev) =>
          prev.map((msg) => {
            if (!msg.tools) return msg;
            return {
              ...msg,
              tools: msg.tools.map((t) =>
                t.id === toolId
                  ? { ...t, result: ev.payload.result, status: "done" as const }
                  : t
              ),
            };
          })
        );
      })
    );

    // Turn done
    unsubs.push(
      listen("pcb:turn-done", () => {
        setBusy(false);
        setMessages((prev) => {
          const last = prev[prev.length - 1];
          if (last?.streaming) {
            return [...prev.slice(0, -1), { ...last, streaming: false }];
          }
          return prev;
        });
        onSpecUpdated?.();
      })
    );

    // Error
    unsubs.push(
      listen<{ error: string }>("pcb:error", (ev) => {
        setBusy(false);
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: "assistant",
            content: `Error: ${ev.payload.error}`,
          },
        ]);
      })
    );

    // Spec updated — notify parent
    unsubs.push(
      listen("pcb:pcb-spec-updated", () => {
        onSpecUpdated?.();
      })
    );

    return () => {
      unsubs.forEach((p) => p.then((fn) => fn()));
    };
  }, [onSpecUpdated]);

  const handleSend = useCallback(
    async (text?: string) => {
      const msg = (text ?? input).trim();
      if (!msg || busy) return;
      setInput("");
      setBusy(true);
      setMessages((prev) => [
        ...prev,
        { id: `u-${Date.now()}`, role: "user", content: msg },
      ]);
      try {
        await invoke("send_pcb_message", { message: msg });
      } catch (e: unknown) {
        setBusy(false);
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: "assistant",
            content: `Failed to send: ${e}`,
          },
        ]);
      }
    },
    [input, busy]
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleClear = async () => {
    setMessages([]);
    await invoke("clear_pcb_conversation");
  };

  const handleModelChange = async (e: React.ChangeEvent<HTMLSelectElement>) => {
    const m = e.target.value;
    setModel(m);
    await invoke("set_pcb_model", { model: m });
  };

  return (
    <div className="pcb-chat">
      <div className="pcb-chat-header">
        <span className="pcb-chat-title">PCB Chat</span>
        <div className="pcb-chat-controls">
          <select className="model-select" value={model} onChange={handleModelChange}>
            <option value="sonnet">Sonnet</option>
            <option value="opus">Opus</option>
            <option value="haiku">Haiku</option>
          </select>
          <button className="btn btn-sm btn-secondary" onClick={handleClear}>
            Clear
          </button>
        </div>
      </div>

      <div className="pcb-chat-messages" ref={scrollRef}>
        {messages.length === 0 && (
          <div className="pcb-chat-empty">
            <div className="pcb-chat-empty-icon">⬛</div>
            <p>Describe your PCB requirements. Import a circuit spec or start from scratch.</p>
            <div className="chat-empty-examples">
              <button className="example-chip" onClick={() => handleSend("Design a 2-layer PCB for the imported circuit spec. Place components logically grouped by function and add a GND pour on B.Cu.")}>
                Design from spec
              </button>
              <button className="example-chip" onClick={() => handleSend("Route all I2C traces on F.Cu, add decoupling caps near each IC, and check trace widths against JLCPCB rules.")}>
                Route I2C + decouple
              </button>
              <button className="example-chip" onClick={() => handleSend("Add M3 mounting holes at all four corners with 3mm keepout and a board outline on Edge.Cuts.")}>
                Add mounting holes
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

      <div className="pcb-chat-input-row">
        <textarea
          ref={textareaRef}
          className="pcb-chat-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={busy ? "Designing…" : "Describe PCB changes… (Enter to send)"}
          disabled={busy}
          rows={3}
        />
        <button
          className="btn btn-primary pcb-chat-send"
          onClick={() => handleSend()}
          disabled={busy || !input.trim()}
        >
          {busy ? "…" : "→"}
        </button>
      </div>
    </div>
  );
}
