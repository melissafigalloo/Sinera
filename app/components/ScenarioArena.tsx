import { SCENARIOS } from "./mock";

export default function ScenarioArena() {
  return (
    <section className="panel">
      <div className="panel-title">
        <h2>Scenario Arena</h2>
        <span className="badge purple">4 scenarios</span>
      </div>
      <div className="scenario-grid">
        {SCENARIOS.map((scenario) => (
          <article
            key={scenario.name}
            className={`scenario-card${scenario.recommended ? " recommended" : ""}`}
          >
            <div className="scenario-name">{scenario.name}</div>
            <div className="scenario-desc">{scenario.description}</div>
            <div className="scenario-meta">
              <span className="risk-meter">
                <span className="risk-dots" aria-label={`Risk ${scenario.risk} of 3`}>
                  {[1, 2, 3].map((level) => (
                    <span key={level} className={`risk-dot${level <= scenario.risk ? " on" : ""}`} />
                  ))}
                </span>
                Risk {scenario.risk}/3
              </span>
              <span>{scenario.status}</span>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}