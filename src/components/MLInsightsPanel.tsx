import React, { useMemo, useState } from 'react';
import { predictAll } from '../services/mlService';
import { GradeLabel, PredictAllRequest, PredictAllResponse, RiskLevel } from '../types/mlTypes';

const gradeOrder: GradeLabel[] = ['O', 'A+', 'A', 'B+', 'B', 'C', 'F'];

const defaultFormState: PredictAllRequest = {
  student_id: 'STU001',
  study_hours: 22,
  attendance: 85,
  assignment_completion: 78,
  exam_score: 72,
  motivation: 1,
  stress_level: 1,
  discussions: 8,
  online_courses: 5,
  sem1_marks: 68,
  sem2_marks: 71,
  sem3_marks: 74,
  sem4_marks: 70
};

const getRiskPillClass = (riskLevel: RiskLevel) => {
  if (riskLevel === 'High') return 'bg-red-500/15 text-red-400 border border-red-500/30';
  if (riskLevel === 'Medium') return 'bg-yellow-500/15 text-yellow-400 border border-yellow-500/30';
  return 'bg-green-500/15 text-green-400 border border-green-500/30';
};

const MLInsightsPanel: React.FC = () => {
  const [formState, setFormState] = useState<PredictAllRequest>(defaultFormState);
  const [response, setResponse] = useState<PredictAllResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const passProbabilityPct = useMemo(
    () => Math.max(0, Math.min(100, (response?.risk.pass_probability || 0) * 100)),
    [response]
  );

  const averagePct = useMemo(
    () => Math.max(0, Math.min(100, response?.performance.predicted_average || 0)),
    [response]
  );

  const updateNumberField = (key: keyof PredictAllRequest, value: string) => {
    if (key === 'student_id') return;
    setFormState((prev) => ({ ...prev, [key]: Number(value) }));
  };

  const validate = () => {
    if (formState.attendance < 60 || formState.attendance > 100) {
      return 'Attendance must be between 60 and 100.';
    }
    if (formState.study_hours < 5 || formState.study_hours > 44) {
      return 'Study hours must be between 5 and 44.';
    }
    return null;
  };

  const handleAnalyse = async () => {
    const validationError = validate();
    if (validationError) {
      setError(validationError);
      return;
    }

    setError(null);
    setIsLoading(true);
    try {
      const result = await predictAll(formState);
      setResponse(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Prediction failed.';
      setError(message);
    } finally {
      setIsLoading(false);
    }
  };

  const trendIcon =
    response?.performance.performance_trend === 'Improving'
      ? 'fa-arrow-trend-up text-green-400'
      : response?.performance.performance_trend === 'Declining'
      ? 'fa-arrow-trend-down text-red-400'
      : 'fa-arrow-right text-blue-400';

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4">
      <div className="glass-panel p-8 rounded-[2.5rem] border border-white/5 shadow-2xl space-y-5">
        <div className="flex items-center gap-3">
          <i className="fas fa-user-graduate text-blue-400"></i>
          <h3 className="text-xl font-black italic text-white uppercase tracking-tight">Student Input Form</h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 ml-1 block mb-2">Student ID</label>
            <input
              type="text"
              className="w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white"
              value={formState.student_id}
              onChange={(e) => setFormState((prev) => ({ ...prev, student_id: e.target.value }))}
            />
            <p className="text-[10px] text-slate-500 mt-1 uppercase tracking-wide">
              ID is a label only. Predictions use the academic inputs below.
            </p>
          </div>
          <div>
            <label className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 ml-1 block mb-2">Study Hours</label>
            <input
              type="number"
              min={5}
              max={44}
              className="w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white"
              value={formState.study_hours}
              onChange={(e) => updateNumberField('study_hours', e.target.value)}
            />
          </div>
          <div>
            <label className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 ml-1 block mb-2">Attendance %</label>
            <input
              type="number"
              min={60}
              max={100}
              className="w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white"
              value={formState.attendance}
              onChange={(e) => updateNumberField('attendance', e.target.value)}
            />
          </div>
          <div>
            <label className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 ml-1 block mb-2">Assignment %</label>
            <input
              type="number"
              className="w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white"
              value={formState.assignment_completion}
              onChange={(e) => updateNumberField('assignment_completion', e.target.value)}
            />
          </div>
          <div>
            <label className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 ml-1 block mb-2">Exam Score</label>
            <input
              type="number"
              className="w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white"
              value={formState.exam_score}
              onChange={(e) => updateNumberField('exam_score', e.target.value)}
            />
          </div>
          <div>
            <label className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 ml-1 block mb-2">Motivation (0-2)</label>
            <input
              type="number"
              min={0}
              max={2}
              className="w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white"
              value={formState.motivation}
              onChange={(e) => updateNumberField('motivation', e.target.value)}
            />
          </div>
          <div>
            <label className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 ml-1 block mb-2">Stress (0-2)</label>
            <input
              type="number"
              min={0}
              max={2}
              className="w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white"
              value={formState.stress_level}
              onChange={(e) => updateNumberField('stress_level', e.target.value)}
            />
          </div>
          <div>
            <label className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 ml-1 block mb-2">Discussions</label>
            <input
              type="number"
              className="w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white"
              value={formState.discussions}
              onChange={(e) => updateNumberField('discussions', e.target.value)}
            />
          </div>
          <div>
            <label className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 ml-1 block mb-2">Online Courses</label>
            <input
              type="number"
              className="w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white"
              value={formState.online_courses}
              onChange={(e) => updateNumberField('online_courses', e.target.value)}
            />
          </div>
          <div>
            <label className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 ml-1 block mb-2">Sem 1 Marks</label>
            <input
              type="number"
              className="w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white"
              value={formState.sem1_marks}
              onChange={(e) => updateNumberField('sem1_marks', e.target.value)}
            />
          </div>
          <div>
            <label className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 ml-1 block mb-2">Sem 2 Marks</label>
            <input
              type="number"
              className="w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white"
              value={formState.sem2_marks}
              onChange={(e) => updateNumberField('sem2_marks', e.target.value)}
            />
          </div>
          <div>
            <label className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 ml-1 block mb-2">Sem 3 Marks</label>
            <input
              type="number"
              className="w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white"
              value={formState.sem3_marks}
              onChange={(e) => updateNumberField('sem3_marks', e.target.value)}
            />
          </div>
          <div>
            <label className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 ml-1 block mb-2">Sem 4 Marks</label>
            <input
              type="number"
              className="w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white"
              value={formState.sem4_marks}
              onChange={(e) => updateNumberField('sem4_marks', e.target.value)}
            />
          </div>
        </div>

        <div className="pt-4 border-t border-white/5 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <button
            onClick={handleAnalyse}
            disabled={isLoading}
            className="w-full md:w-64 bg-gradient-purple-blue text-white rounded-2xl px-8 py-4 text-xs font-black uppercase tracking-[0.2em] transition-all shadow-xl shadow-blue-600/30 disabled:opacity-50 flex items-center justify-center gap-3"
          >
            {isLoading ? (
              <>
                <i className="fas fa-spinner fa-spin"></i>
                Analysing...
              </>
            ) : (
              <>
                <i className="fas fa-chart-line"></i>
                Analyse Student
              </>
            )}
          </button>
          {error && <p className="text-red-400 text-xs font-bold uppercase tracking-widest">{error}</p>}
        </div>
      </div>

      {response && (
        <>
          <div className="glass-panel p-8 rounded-3xl border border-white/5 shadow-xl space-y-5">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <h4 className="text-lg font-black italic text-white uppercase">Risk Card</h4>
              <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest ${getRiskPillClass(response.risk.risk_level)}`}>
                {response.risk.risk_level} Risk
              </span>
            </div>

            {response.risk.alert_educator && (
              <div className="p-4 bg-red-950/30 border border-red-500/30 rounded-2xl text-red-300 text-xs font-black uppercase tracking-widest">
                Immediate educator attention recommended for this student.
              </div>
            )}

            <div>
              <div className="flex items-center justify-between text-[11px] font-black uppercase tracking-widest text-slate-500 mb-2">
                <span>Pass Probability</span>
                <span className="text-blue-400">{passProbabilityPct.toFixed(1)}%</span>
              </div>
              <div className="h-3 rounded-full bg-slate-900 border border-slate-800 overflow-hidden">
                <div
                  className={`h-full ${response.risk.risk_level === 'High' ? 'bg-red-500' : response.risk.risk_level === 'Medium' ? 'bg-yellow-500' : 'bg-green-500'}`}
                  style={{ width: `${passProbabilityPct}%` }}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="space-y-3">
                <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Top Risk Factors</p>
                {response.risk.top_risk_factors.slice(0, 3).map((factor, index) => (
                  <div key={`${factor}-${index}`} className="bg-slate-900/60 border border-slate-800 rounded-xl px-4 py-3 text-sm text-slate-300">
                    {factor}
                  </div>
                ))}
              </div>
              <div className="space-y-3">
                <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Recommendations</p>
                {response.risk.recommendations.map((recommendation, index) => (
                  <div key={`${recommendation}-${index}`} className="bg-blue-600/10 border border-blue-500/20 rounded-xl px-4 py-3 text-sm text-blue-200">
                    {recommendation}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="glass-panel p-8 rounded-3xl border border-white/5 shadow-xl space-y-5">
            <h4 className="text-lg font-black italic text-white uppercase">Grade Prediction Card</h4>

            <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4">
              <div>
                <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Predicted Grade</p>
                <p className="text-5xl font-black text-white italic tracking-tight">{response.grade.predicted_grade}</p>
              </div>
              <div className="text-sm text-slate-400">
                Confidence: <span className="font-black text-blue-400">{(response.grade.confidence * 100).toFixed(1)}%</span>
              </div>
            </div>

            <div className="space-y-3">
              {gradeOrder.map((grade) => {
                const value = Math.max(0, Math.min(100, (response.grade.grade_probabilities[grade] || 0) * 100));
                return (
                  <div key={grade}>
                    <div className="flex items-center justify-between text-[11px] font-black uppercase tracking-widest text-slate-500 mb-1">
                      <span>{grade}</span>
                      <span className="text-blue-400">{value.toFixed(1)}%</span>
                    </div>
                    <div className="h-2.5 rounded-full bg-slate-900 border border-slate-800 overflow-hidden">
                      <div className="h-full bg-blue-500" style={{ width: `${value}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="p-4 bg-yellow-500/10 border border-yellow-500/20 rounded-2xl text-yellow-100 text-sm">
              <p className="text-[10px] font-black uppercase tracking-widest text-yellow-400 mb-2">Improvement Tip</p>
              {response.grade.improvement_tip}
            </div>

            <div className="flex flex-wrap gap-2">
              {response.grade.shap_top_factors.map((factor, index) => (
                <span key={`${factor}-${index}`} className="px-3 py-1 rounded-full bg-slate-900 border border-slate-700 text-xs font-black uppercase tracking-wider text-slate-300">
                  {factor}
                </span>
              ))}
            </div>
          </div>

          <div className="glass-panel p-8 rounded-3xl border border-white/5 shadow-xl space-y-5">
            <h4 className="text-lg font-black italic text-white uppercase">Performance Card</h4>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-center">
              <div className="flex justify-center">
                <div
                  className="w-36 h-36 rounded-full p-2"
                  style={{
                    background: `conic-gradient(#3b82f6 ${averagePct * 3.6}deg, rgba(15,23,42,0.95) 0deg)`
                  }}
                >
                  <div className="w-full h-full rounded-full bg-[#020617] border border-white/5 flex flex-col items-center justify-center">
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Predicted Avg</p>
                    <p className="text-3xl font-black text-white">{response.performance.predicted_average.toFixed(2)}</p>
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center gap-2 text-sm text-slate-300">
                  <i className={`fas ${trendIcon}`}></i>
                  <span>Trend: <span className="font-black text-white">{response.performance.performance_trend}</span></span>
                </div>
                <div className="inline-flex px-3 py-1 rounded-full bg-blue-600/15 border border-blue-500/30 text-blue-300 text-xs font-black uppercase tracking-widest">
                  Percentile {response.performance.percentile_estimate}
                </div>
              </div>

              <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-2xl text-sm text-slate-300">
                {response.performance.study_recommendation}
              </div>
            </div>
          </div>

          {response.alert_educator && (
            <div className="glass-panel p-8 rounded-3xl border border-red-500/30 bg-red-950/20 shadow-xl space-y-3">
              <h4 className="text-lg font-black italic text-red-300 uppercase">Educator Alert Panel</h4>
              <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/30 text-red-200 text-xs font-black uppercase tracking-widest">
                This student needs immediate attention.
              </div>
              <div className="space-y-2">
                {response.risk.top_risk_factors.slice(0, 3).map((factor, index) => (
                  <div key={`${factor}-${index}`} className="bg-slate-900/70 border border-red-500/20 rounded-xl px-4 py-3 text-sm text-slate-200">
                    {factor}
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default MLInsightsPanel;
