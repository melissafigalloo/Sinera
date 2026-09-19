import Sidebar from "./Sidebar";
import Header from "./Header";
import KpiCard from "./KpiCard";
import TrendChart from "./TrendChart";
import RegionalPerformance from "./RegionalPerformance";
import KeySignalCard from "./KeySignalCard";
import ScenarioArena from "./ScenarioArena";
import BusinessQuestions from "./BusinessQuestions";
import AssistantPanel from "./AssistantPanel";
import QuickActions from "./QuickActions";
import Footer from "./Footer";
import { KPIS } from "./mock";

export default function Dashboard() {
  return (
    <div className="dashboard">
      <Sidebar />
      <div className="dashboard-main">
        <Header title="Business Pulse" subtitle="Current state of the simulated business" />
        <main className="dashboard-content">
          <section className="kpi-grid" aria-label="Key performance indicators">
            {KPIS.map((kpi) => (
              <KpiCard key={kpi.key} kpi={kpi} />
            ))}
          </section>

          <section className="analytics-grid">
            <TrendChart />
            <RegionalPerformance />
          </section>

          <section className="lower-grid">
            <KeySignalCard />
            <ScenarioArena />
            <BusinessQuestions />
          </section>

          <QuickActions />

          <section className="assistant-grid">
            <AssistantPanel />
            <div className="panel">
              <div className="panel-title">
                <h2>Decision Pipeline</h2>
                <span className="panel-sub">Recent activity</span>
              </div>
              <div className="question-list">
                <div className="question-item">
                  <span>Revenue decline investigated — cause attributed to softened demand.</span>
                  <span className="question-source">Investigation</span>
                </div>
                <div className="question-item">
                  <span>Scenario “Aggressive Expansion” simulated and compared.</span>
                  <span className="question-source">Scenario Arena</span>
                </div>
                <div className="question-item">
                  <span>Outcome recorded for the April baseline decision.</span>
                  <span className="question-source">Outcomes &amp; Learning</span>
                </div>
              </div>
            </div>
          </section>

          <Footer />
        </main>
      </div>
    </div>
  );
}