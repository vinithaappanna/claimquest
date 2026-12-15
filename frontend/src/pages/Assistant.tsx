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
  followup?: { intent: string; payer: string | null };
}

interface AssistantCtx {
  last_intent?: string | null;
  payer?: string | null;
}

const greeting: Msg = {
  role: "bot",
  text: "Ask about denial trends, payer behavior, top denial reasons, revenue scenarios, or which pending claims to review first. The data is synthetic.",
  mode: "deterministic",
};

export default function AssistantPage() {
  const [messages, setMessages] = useState<Msg[]>([greeting]);
  const [input, setInput] = useState("");
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [ctx, setCtx] = useState<AssistantCtx | null>(null);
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
    if (last) log.scrollTo({ top: log.scrollTop + last.getBoundingClientRect().top - log.getBoundingClientRect().top });
    else log.scrollTo({ top: log.scrollHeight });
  }, [messages]);

  const ask = async (q: string) => {
    const question = q.trim();
    if (!question || busy) return;
    setMessages((m) => [...m, { role: "user", text: question }]);
    setInput("");
    setBusy(true);
    try {
      const res = await api.ask(question, ctx);
      setMessages((m) => [...m, { role: "bot", text: res.answer, table: res.table, chart: res.chart, mode: res.mode, fallback: res.fallback, followup: res.followup }]);
      if (["denial_rate", "top_reasons", "processing_time", "top_payer"].includes(res.intent)) {
        setCtx({ last_intent: res.intent, payer: res.entities?.payer ?? null });
      } else if (res.intent !== "clarification") {
        setCtx(null);
      }
    } catch (e: any) {
      setMessages((m) => [...m, { role: "bot", text: `I could not answer that: ${e.message}` }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="assistant-page">
      <div className="page-head">
        <h2>AI Assistant</h2>
        <p>
          Answers from live synthetic data. Ask about denial rates, denial reasons, or processing times, then try
          "What about Meridian?" Follow-up context stays on this page until you leave or start over.
        </p>
      </div>

      <div className="suggestions">
        {suggestions.map((s) => (
          <button key={s} disabled={busy} onClick={() => ask(s)}>
            {s}
          </button>
        ))}
      </div>

      <Card>
        <div className="assistant-toolbar">
          <p className="footnote">{ctx ? `Follow-up context: ${ctx.payer ?? "all payers"}` : "No follow-up context yet"}</p>
          <button className="btn btn-secondary" type="button" disabled={busy || messages.length === 1} onClick={() => {
            setCtx(null);
            setInput("");
            setMessages([greeting]);
          }}>Start over</button>
        </div>
        <div className="chat-log" ref={logRef} style={{ maxHeight: "62vh", overflowY: "auto" }}>
          {messages.map((m, i) => (
            <div key={i} className={`chat-msg ${m.role === "user" ? "user" : "bot"}`}>
              {m.role === "bot" && (
                <div className="mode-tag">
                  {m.mode === "llm" ? "LLM answer" : "Built-in analytics engine"}
                  {m.fallback ? " · LLM unavailable, used fallback" : ""}
                  {m.followup ? ` · Follow-up${m.followup.payer ? `: ${m.followup.payer}` : " across all payers"}` : ""}
                </div>
              )}
              <div>{m.text}</div>
              {m.chart && m.chart.x?.length > 0 && (
                <div className="assistant-chart">
                  <h3>{m.chart.title}</h3>
                  {m.chart.note && <p className="footnote">{m.chart.note}</p>}
                  <Plot
                    height={260}
                    pngExport={{ title: m.chart.title, note: m.chart.note }}
                    data={[
                      m.chart.type === "bar"
                        ? { x: m.chart.x, y: m.chart.y, type: "bar", marker: { color: "#0e7c7b" } }
                        : { x: m.chart.x, y: m.chart.y, type: "scatter", mode: "lines+markers", line: { color: "#0e7c7b", width: 2.5 } },
                    ]}
                    layout={{
                      showlegend: false,
                      xaxis: m.chart.type === "bar"
                        ? { tickmode: "array", tickvals: m.chart.x, ticktext: m.chart.x, tickangle: -25, automargin: true }
                        : { nticks: 7 },
                      yaxis: {
                        tickformat: m.chart.format === "percent" ? ".0%" : undefined,
                        tickprefix: m.chart.format === "currency" ? "$" : undefined,
                        autorange: true, rangemode: "tozero",
                      },
                    }}
                  />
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
            aria-label="Ask a question"
            maxLength={1000}
            placeholder={ctx ? "Ask a follow-up, or start a new question..." : "Ask about denials, payers, trends, revenue, risk..."}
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
