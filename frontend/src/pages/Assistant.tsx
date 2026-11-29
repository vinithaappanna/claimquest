import React, { useEffect, useRef, useState } from "react";
import { api } from "../api";
import Plot from "../components/Plot";
import { Card } from "../components/ui";

interface Msg {
  role: "user" | "bot";
  text: string;
  table?: any[];
  chart?: any;
  mode?: string;
  fallback?: boolean;
}

export default function AssistantPage() {
  const [messages, setMessages] = useState<Msg[]>([
    {
      role: "bot",
      text: "Ask me anything about this synthetic claims dataset: denial trends, payer behavior, top denial reasons, revenue at stake, or which claims to work first.",
      mode: "deterministic",
    },
  ]);
  const [input, setInput] = useState("");
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api.assistantSuggestions().then((s) => setSuggestions(s.questions)).catch(() => {});
  }, []);

  useEffect(() => {
    // Keep the asked question at the top of the pane so the full answer
    // (text, chart title, basis caveat, table) reads from its start instead
    // of being clipped by a scroll-to-bottom.
    const log = logRef.current;
    if (!log) return;
    const userMsgs = log.querySelectorAll(".chat-msg.user");
    const last = userMsgs[userMsgs.length - 1];
    if (last) last.scrollIntoView({ block: "start" });
    else log.scrollTo({ top: log.scrollHeight });
  }, [messages]);

  const ask = async (q: string) => {
    const question = q.trim();
    if (!question || busy) return;
    setMessages((m) => [...m, { role: "user", text: question }]);
    setInput("");
    setBusy(true);
    try {
      const res = await api.ask(question);
      setMessages((m) => [...m, { role: "bot", text: res.answer, table: res.table, chart: res.chart, mode: res.mode, fallback: res.fallback }]);
    } catch (e: any) {
      setMessages((m) => [...m, { role: "bot", text: `I could not answer that: ${e.message}` }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="page-head">
        <h2>AI Assistant</h2>
        <p>
          Natural-language answers computed live from the dataset. Uses the built-in analytics engine; if an LLM API key is
          configured it answers with that instead, with automatic fallback.
        </p>
      </div>

      <div className="suggestions">
        {suggestions.map((s) => (
          <button key={s} onClick={() => ask(s)}>
            {s}
          </button>
        ))}
      </div>

      <Card>
        <div className="chat-log" ref={logRef} style={{ maxHeight: "62vh", overflowY: "auto" }}>
          {messages.map((m, i) => (
            <div key={i} className={`chat-msg ${m.role === "user" ? "user" : "bot"}`}>
              {m.role === "bot" && (
                <div className="mode-tag">
                  {m.mode === "llm" ? "LLM answer" : "Built-in analytics engine"}
                  {m.fallback ? " · LLM unavailable, used fallback" : ""}
                </div>
              )}
              <div>{m.text}</div>
              {m.chart && m.chart.x?.length > 0 && (
                <div style={{ marginTop: 10 }}>
                  <Plot
                    height={260}
                    data={[
                      m.chart.type === "bar"
                        ? { x: m.chart.x, y: m.chart.y, type: "bar", marker: { color: "#0e7c7b" } }
                        : { x: m.chart.x, y: m.chart.y, type: "scatter", mode: "lines+markers", line: { color: "#0e7c7b", width: 2.5 } },
                    ]}
                    layout={{ title: { text: m.chart.title, font: { size: 13 } }, showlegend: false, yaxis: { tickformat: m.chart.y?.[0] < 1 ? ".0%" : undefined, autorange: true, rangemode: "tozero" } }}
                  />
                  {m.chart.note && <p className="footnote" style={{ marginTop: 4 }}>{m.chart.note}</p>}
                </div>
              )}
              {m.table && m.table.length > 0 && (
                <div style={{ overflowX: "auto", marginTop: 10 }}>
                  <table className="data">
                    <thead>
                      <tr>
                        {Object.keys(m.table[0]).map((k) => (
                          <th key={k}>{k.replace(/_/g, " ")}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {m.table.slice(0, 10).map((row: any, j: number) => (
                        <tr key={j}>
                          {Object.values(row).map((v: any, k) => (
                            <td key={k}>{String(v)}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))}
          {busy && <div className="chat-msg bot">Thinking...</div>}
        </div>
        <form
          className="ask-bar"
          onSubmit={(e) => {
            e.preventDefault();
            ask(input);
          }}
        >
          <input
            type="text"
            placeholder="Ask about denials, payers, trends, revenue, risk..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
          <button className="btn btn-primary" disabled={busy || input.trim().length < 3}>
            Ask
          </button>
        </form>
      </Card>
    </div>
  );
}
