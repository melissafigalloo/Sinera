import { ASSISTANT_SUGGESTIONS } from "./mock";

export default function AssistantPanel() {
  return (
    <section className="panel">
      <div className="panel-title">
        <h2>AI Assistant</h2>
        <span className="badge accent">Ready</span>
      </div>
      <div className="assistant">
        <div className="assistant-bubble ai">
          I can summarize the business pulse, explain detected signals, and
          draft scenarios. All calculations stay deterministic in the SINERA
          core.
        </div>
        <div className="assistant-suggestions">
          {ASSISTANT_SUGGESTIONS.map((suggestion) => (
            <div key={suggestion} className="suggestion">
              {suggestion}
            </div>
          ))}
        </div>
        <div className="assistant-input">
          <input type="text" placeholder="Ask a business question…" aria-label="Ask a business question" />
        </div>
      </div>
    </section>
  );
}