import { BUSINESS_QUESTIONS } from "./mock";

export default function BusinessQuestions() {
  return (
    <section className="panel">
      <div className="panel-title">
        <h2>Business Questions</h2>
        <span className="panel-sub">Suggested next analyses</span>
      </div>
      <div className="question-list">
        {BUSINESS_QUESTIONS.map((item, index) => (
          <div key={item.question} className="question-item">
            <span>{index + 1}. {item.question}</span>
            <span className="question-source">{item.source}</span>
          </div>
        ))}
      </div>
    </section>
  );
}