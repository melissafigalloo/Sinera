import { KEY_SIGNALS } from "./mock";

const SEVERITY_CLASS: Record<string, string> = {
  high: "badge danger",
  medium: "badge warning",
  low: "badge success",
};

export default function KeySignalCard() {
  return (
    <section className="panel">
      <div className="panel-title">
        <h2>Key Signals</h2>
        <span className="badge accent">Detected</span>
      </div>
      <div className="signal-list">
        {KEY_SIGNALS.map((signal) => (
          <div key={signal.metric} className={`signal-item${signal.primary ? " primary" : ""}`}>
            <div className="signal-metric">{signal.metric}</div>
            <div>
              <div className="signal-desc">{signal.description}</div>
              <div className="signal-meta">{signal.meta}</div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}