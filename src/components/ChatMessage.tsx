import React from "react";

interface ToolExec {
  id: string;
  name: string;
  input: string;
  result?: string;
  status: "running" | "done" | "error";
}

interface ChatMessageProps {
  role: "user" | "assistant" | "system";
  content: string;
  tools?: ToolExec[];
  streaming?: boolean;
}

export default function ChatMessage({
  role,
  content,
  tools,
  streaming,
}: ChatMessageProps) {
  return (
    <div className={`chat-msg chat-msg-${role}`}>
      <div className="chat-msg-avatar">
        {role === "user" ? "You" : role === "assistant" ? "FF" : "sys"}
      </div>
      <div className="chat-msg-body">
        {content && <div className="chat-msg-content">{renderContent(content)}</div>}
        {tools &&
          tools.map((tool) => (
            <ToolBlock key={tool.id} tool={tool} />
          ))}
        {streaming && <span className="chat-cursor" />}
      </div>
    </div>
  );
}

function ToolBlock({ tool }: { tool: ToolExec }) {
  const isRunning = tool.status === "running";
  const inputPreview = truncate(tool.input, 200);

  return (
    <div className={`tool-block tool-${tool.status}`}>
      <div className="tool-header">
        <span className="tool-indicator">
          {isRunning ? "..." : tool.status === "done" ? "ok" : "err"}
        </span>
        <span className="tool-name">{tool.name}</span>
        {isRunning && <span className="tool-spinner" />}
      </div>
      {inputPreview && (
        <pre className="tool-input">{inputPreview}</pre>
      )}
      {tool.result && (
        <details className="tool-result-details">
          <summary>Output</summary>
          <pre className="tool-result">{truncate(tool.result, 2000)}</pre>
        </details>
      )}
    </div>
  );
}

/** Return true if a code block's content is a flashforge circuit spec. */
function isCircuitSpec(codeContent: string): boolean {
  const trimmed = codeContent.trim();
  if (!trimmed.startsWith("{")) return false;
  if (!trimmed.includes('"board"') && !trimmed.includes('"modules"')) return false;
  try {
    const obj = JSON.parse(trimmed);
    return obj && (obj.board !== undefined || Array.isArray(obj.modules));
  } catch {
    return false;
  }
}

/** Return true if a code block's content is a flashforge PCB spec. */
function isPcbSpec(codeContent: string): boolean {
  const trimmed = codeContent.trim();
  if (!trimmed.startsWith("{")) return false;
  if (!trimmed.includes('"components"') || !trimmed.includes('"nets"')) return false;
  if (!trimmed.includes('"board"') || !trimmed.includes('"stack_up"')) return false;
  try {
    const obj = JSON.parse(trimmed);
    return obj && obj.components !== undefined && obj.nets !== undefined && obj.stack_up !== undefined;
  } catch {
    return false;
  }
}

/** Return true if a code block's content is a flashforge CAD spec. */
function isCadSpec(codeContent: string): boolean {
  const trimmed = codeContent.trim();
  if (!trimmed.startsWith("{")) return false;
  if (!trimmed.includes('"component"') && !trimmed.includes('"overall_dimensions"')) return false;
  // Exclude circuit specs that might share some keys
  if (trimmed.includes('"board"') && trimmed.includes('"modules"')) return false;
  try {
    const obj = JSON.parse(trimmed);
    return obj && (obj.component !== undefined || obj.overall_dimensions !== undefined);
  } catch {
    return false;
  }
}

// Simple content renderer: handles code blocks, inline code, bold
function renderContent(text: string) {
  const parts: (string | React.ReactElement)[] = [];
  const lines = text.split("\n");
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Code block
    if (line.trimStart().startsWith("```")) {
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trimStart().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // skip closing ```
      const codeContent = codeLines.join("\n");
      // Suppress PCB spec blocks — they go to the PCB tab viewer
      if (isPcbSpec(codeContent)) {
        parts.push(
          <div key={key++} className="spec-badge">
            <span className="spec-badge-icon">⬛</span>
            <span>PCB spec sent to <strong>PCB</strong> tab</span>
          </div>
        );
        continue;
      }
      // Suppress circuit spec blocks — they go to the Specs tab instead
      if (isCircuitSpec(codeContent)) {
        parts.push(
          <div key={key++} className="spec-badge">
            <span className="spec-badge-icon">⚡</span>
            <span>Circuit spec sent to <strong>Specs</strong> tab</span>
          </div>
        );
        continue;
      }
      // Suppress CAD spec blocks — they trigger auto-generation in the CAD tab
      if (isCadSpec(codeContent)) {
        parts.push(
          <div key={key++} className="spec-badge">
            <span className="spec-badge-icon">⚙</span>
            <span>CAD spec sent to <strong>CAD</strong> tab</span>
          </div>
        );
        continue;
      }
      parts.push(
        <pre key={key++} className="code-block" data-lang={lang || undefined}>
          <code>{codeContent}</code>
        </pre>
      );
      continue;
    }

    // Regular line — process inline elements
    parts.push(
      <span key={key++}>
        {renderInline(line)}
        {i < lines.length - 1 && <br />}
      </span>
    );
    i++;
  }

  return <>{parts}</>;
}

function renderInline(text: string) {
  const parts: (string | React.ReactElement)[] = [];
  let remaining = text;
  let key = 0;

  while (remaining.length > 0) {
    // Inline code
    const codeMatch = remaining.match(/^(.*?)`([^`]+)`/);
    if (codeMatch) {
      if (codeMatch[1]) parts.push(codeMatch[1]);
      parts.push(
        <code key={key++} className="inline-code">
          {codeMatch[2]}
        </code>
      );
      remaining = remaining.slice(codeMatch[0].length);
      continue;
    }

    // Bold
    const boldMatch = remaining.match(/^(.*?)\*\*([^*]+)\*\*/);
    if (boldMatch) {
      if (boldMatch[1]) parts.push(boldMatch[1]);
      parts.push(<strong key={key++}>{boldMatch[2]}</strong>);
      remaining = remaining.slice(boldMatch[0].length);
      continue;
    }

    // No more matches
    parts.push(remaining);
    break;
  }

  return <>{parts}</>;
}

function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  return s.slice(0, max) + "...";
}
