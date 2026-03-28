import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { GradeLabel, PredictAllResponse, RiskLevel } from '../types/mlTypes';
import { useAuth } from '../context/AuthContext';

interface PersonalData {
  roll_no: string;
  study_hours: number;
  attendance: number;
  assignment_completion: number;
  exam_score: number;
  motivation: number;
  stress_level: number;
  discussions: number;
  online_courses: number;
  sem1_marks: number;
  sem2_marks: number;
  sem3_marks: number;
  sem4_marks: number;
  average: number;
  grade: GradeLabel | string;
  pass_fail: string;
}

interface StudentDashboardPayload {
  roll_no: string;
  personal_data: PersonalData;
  predictions: PredictAllResponse;
  class_comparison: {
    student_average: number;
    class_average: number;
    student_percentile: number;
    attendance_vs_class: {
      student: number;
      class_avg: number;
    };
    grade_vs_class: {
      student_grade: GradeLabel | string;
      most_common_grade: GradeLabel | string;
    };
  };
  semester_trend: Array<{ semester: string; marks: number }>;
  alert_educator: boolean;
}

const gradeOrder: GradeLabel[] = ['O', 'A+', 'A', 'B+', 'B', 'C', 'F'];
const chartGrid = 'rgba(148,163,184,0.15)';
const axisColor = '#94a3b8';

const API_BASE_CANDIDATES = [
  (import.meta.env.VITE_ML_API_URL ?? '').trim(),
  'http://127.0.0.1:8001',
  'http://localhost:8001'
].filter((url, index, arr) => !!url && arr.indexOf(url) === index);

let activeBaseUrl = API_BASE_CANDIDATES[0] || 'http://127.0.0.1:8001';

const resolveApiBase = async () => {
  const candidates = [activeBaseUrl, ...API_BASE_CANDIDATES.filter((url) => url !== activeBaseUrl)];
  for (const candidate of candidates) {
    try {
      const response = await fetch(`${candidate}/api/health`);
      if (!response.ok) continue;
      activeBaseUrl = candidate;
      return candidate;
    } catch {
      // Try next base URL.
    }
  }
  throw new Error('Cannot reach backend on port 8001.');
};

const getRiskClass = (risk: RiskLevel) => {
  if (risk === 'High') return 'bg-red-500/20 text-red-300 border border-red-500/30';
  if (risk === 'Medium') return 'bg-yellow-500/20 text-yellow-300 border border-yellow-500/30';
  return 'bg-green-500/20 text-green-300 border border-green-500/30';
};

const getGradeClass = (grade: string) => {
  if (grade === 'O' || grade === 'A+') return 'bg-green-500/20 text-green-300 border border-green-500/30';
  if (grade === 'A' || grade === 'B+') return 'bg-blue-500/20 text-blue-300 border border-blue-500/30';
  if (grade === 'B' || grade === 'C') return 'bg-yellow-500/20 text-yellow-300 border border-yellow-500/30';
  return 'bg-red-500/20 text-red-300 border border-red-500/30';
};

const getAttendanceClass = (attendance: number) => {
  if (attendance >= 75) return 'text-green-400';
  if (attendance >= 65) return 'text-yellow-400';
  return 'text-red-400';
};

const deriveAttendanceRisk = (attendance: number): RiskLevel => {
  if (attendance < 75) return 'High';
  if (attendance < 85) return 'Medium';
  return 'Low';
};

const deriveGradeRisk = (average: number, classAverage: number): RiskLevel => {
  const gap = classAverage - average;
  if (average < 50 || gap > 20) return 'High';
  if (average < 65 || gap > 10) return 'Medium';
  return 'Low';
};

const normalizeRisk = (value?: string): RiskLevel | null => {
  const normalized = String(value || '').trim().toLowerCase();
  if (normalized === 'high') return 'High';
  if (normalized === 'medium') return 'Medium';
  if (normalized === 'low') return 'Low';
  return null;
};

const StudentDashboard: React.FC = () => {
  const { rollNo, role, logout } = useAuth();
  const [data, setData] = useState<StudentDashboardPayload | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const fetchDashboard = async () => {
      if (!rollNo) {
        setError('No RollNo found in session. Please login again.');
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      setError(null);

      try {
        const baseUrl = await resolveApiBase();
        const response = await fetch(`${baseUrl}/api/student/${encodeURIComponent(rollNo)}/dashboard`);
        if (!response.ok) {
          throw new Error(`Failed to load student dashboard (${response.status}).`);
        }
        const payload = (await response.json()) as StudentDashboardPayload;
        if (!cancelled) {
          setData(payload);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to load dashboard.';
        if (!cancelled) {
          setError(message);
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    fetchDashboard();
    return () => {
      cancelled = true;
    };
  }, [rollNo]);

  const topPercent = useMemo(() => {
    const percentile = data?.class_comparison.student_percentile ?? 0;
    return Math.max(1, 100 - percentile);
  }, [data]);

  const highestSemester = useMemo(() => {
    if (!data?.semester_trend?.length) return 'Sem 1';
    return [...data.semester_trend].sort((a, b) => b.marks - a.marks)[0].semester;
  }, [data]);

  const recommendationCards = useMemo(() => {
    if (!data) return [];

    const cards: Array<{ key: string; title: string; icon: string; text: string; tone: string }> = [];
    const personal = data.personal_data;
    const riskFactors = data.predictions.risk.top_risk_factors;

    if (personal.attendance < 75) {
      cards.push({
        key: 'attendance',
        title: 'Attendance Recovery',
        icon: 'fa-user-check',
        text: `Attendance is ${personal.attendance}%. Target at least 75% in upcoming classes.`,
        tone: 'border-red-500/30 bg-red-500/10 text-red-200'
      });
    }

    if (personal.study_hours < 20) {
      cards.push({
        key: 'study_hours',
        title: 'Study Hours Boost',
        icon: 'fa-book-open-reader',
        text: `Current study hours are ${personal.study_hours}/week. Increase to 22+ focused hours.`,
        tone: 'border-blue-500/30 bg-blue-500/10 text-blue-200'
      });
    }

    if (personal.assignment_completion < 70) {
      cards.push({
        key: 'assignment',
        title: 'Assignment Completion',
        icon: 'fa-list-check',
        text: `Completion is ${personal.assignment_completion}%. Push this above 80% for safer outcomes.`,
        tone: 'border-yellow-500/30 bg-yellow-500/10 text-yellow-200'
      });
    }

    if (personal.stress_level >= 1) {
      cards.push({
        key: 'stress',
        title: 'Stress Management',
        icon: 'fa-heart-pulse',
        text: 'Stress is elevated. Add weekly recovery slots and simplify revision planning.',
        tone: 'border-purple-500/30 bg-purple-500/10 text-purple-200'
      });
    }

    if (cards.length === 0 && riskFactors.length > 0) {
      cards.push({
        key: 'general',
        title: 'Maintain Momentum',
        icon: 'fa-rocket',
        text: data.predictions.risk.recommendations[0] || 'Keep your current pace and stay consistent.',
        tone: 'border-green-500/30 bg-green-500/10 text-green-200'
      });
    }

    return cards;
  }, [data]);

  if (role !== 'student') {
    return (
      <div className="glass-panel p-8 rounded-3xl border border-yellow-500/30 bg-yellow-950/20 text-yellow-200 text-sm font-bold">
        Student dashboard is only available for student accounts.
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="glass-panel p-10 rounded-[2.5rem] border border-white/5 shadow-2xl text-center text-slate-400 font-black uppercase tracking-widest text-xs">
        <i className="fas fa-spinner fa-spin mr-2"></i>
        Loading student dashboard...
      </div>
    );
  }

  if (error) {
    return (
      <div className="glass-panel p-8 rounded-[2.5rem] border border-red-500/30 bg-red-950/20 text-red-300 text-sm font-bold">
        {error}
      </div>
    );
  }

  if (!data) return null;
  const riskBreakdown = data.predictions.risk.risk_breakdown;
  const attendanceRisk = normalizeRisk(riskBreakdown?.attendance_risk) || deriveAttendanceRisk(data.personal_data.attendance);
  const gradeRisk = normalizeRisk(riskBreakdown?.grade_risk) || deriveGradeRisk(data.personal_data.average, data.class_comparison.class_average);
  const otherRisk = normalizeRisk(riskBreakdown?.other_factors_risk) || data.predictions.risk.risk_level;
  const modelRisk = normalizeRisk(riskBreakdown?.model_risk) || normalizeRisk(data.predictions.risk.model_risk_level || '') || data.predictions.risk.risk_level;

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4">
      {data.alert_educator && (
        <div className="glass-panel p-5 rounded-2xl border border-red-500/35 bg-red-950/25 text-red-200 font-black uppercase tracking-widest text-xs">
          <i className="fas fa-triangle-exclamation mr-2"></i>
          Your teacher has been notified for additional support.
        </div>
      )}

      <div className="glass-panel p-8 rounded-[2.5rem] border border-white/5 shadow-2xl">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h2 className="text-3xl font-black text-white italic uppercase tracking-tight">Welcome, {data.roll_no}</h2>
            <p className="text-slate-500 text-xs font-black uppercase tracking-widest mt-2">Personalized ML dashboard from your dataset record</p>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest ${getGradeClass(String(data.personal_data.grade))}`}>
              Grade {data.personal_data.grade}
            </span>
            <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest ${getRiskClass(data.predictions.risk.risk_level)}`}>
              {data.predictions.risk.risk_level} Risk
            </span>
            <button
              onClick={logout}
              className="px-4 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-[10px] font-black uppercase tracking-widest hover:bg-slate-800 transition-all"
            >
              Logout
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
        <div className="glass-panel p-6 rounded-3xl border border-white/5 shadow-xl">
          <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Attendance</p>
          <p className={`text-4xl font-black mt-2 ${getAttendanceClass(data.personal_data.attendance)}`}>{data.personal_data.attendance}%</p>
        </div>
        <div className="glass-panel p-6 rounded-3xl border border-white/5 shadow-xl">
          <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Current Average</p>
          <p className="text-4xl font-black mt-2 text-white">{data.personal_data.average.toFixed(2)}</p>
        </div>
        <div className="glass-panel p-6 rounded-3xl border border-white/5 shadow-xl">
          <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Highest Semester</p>
          <p className="text-4xl font-black mt-2 text-blue-400">{highestSemester}</p>
        </div>
        <div className="glass-panel p-6 rounded-3xl border border-white/5 shadow-xl">
          <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Status</p>
          <span className={`inline-flex mt-3 px-3 py-1 rounded-full text-xs font-black uppercase tracking-widest ${String(data.personal_data.pass_fail).toUpperCase() === 'PASS' ? 'bg-green-500/20 text-green-300 border border-green-500/30' : 'bg-red-500/20 text-red-300 border border-red-500/30'}`}>
            {data.personal_data.pass_fail}
          </span>
        </div>
      </div>

      <div className="glass-panel p-6 rounded-3xl border border-white/5 shadow-xl">
        <h3 className="text-xs font-black uppercase tracking-widest text-slate-500 mb-4">Semester Performance Trend</h3>
        <div className="h-80">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data.semester_trend}>
              <CartesianGrid strokeDasharray="3 3" stroke={chartGrid} />
              <XAxis dataKey="semester" stroke={axisColor} />
              <YAxis domain={[0, 100]} stroke={axisColor} />
              <Tooltip />
              <Legend />
              <ReferenceLine
                y={data.class_comparison.class_average}
                stroke="#94a3b8"
                strokeDasharray="6 6"
                label={{ value: `Class Avg ${data.class_comparison.class_average}`, fill: '#94a3b8', position: 'insideTopRight' }}
              />
              <Line type="monotone" dataKey="marks" stroke="#3b82f6" strokeWidth={3} dot={{ r: 4 }} name="Your Marks" />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-panel p-6 rounded-3xl border border-white/5 shadow-xl space-y-4">
          <h3 className="text-xs font-black uppercase tracking-widest text-slate-500">Class Comparison</h3>
          <div className="space-y-4">
            <div>
              <div className="flex items-center justify-between text-[11px] font-black uppercase tracking-widest text-slate-500 mb-1">
                <span>Marks: You vs Class</span>
                <span className="text-blue-400">{data.class_comparison.student_average} / {data.class_comparison.class_average}</span>
              </div>
              <div className="h-2.5 rounded-full bg-slate-900 border border-slate-800 overflow-hidden">
                <div className="h-full bg-blue-500" style={{ width: `${Math.min(100, Math.max(0, data.class_comparison.student_average))}%` }} />
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between text-[11px] font-black uppercase tracking-widest text-slate-500 mb-1">
                <span>Attendance: You vs Class</span>
                <span className="text-cyan-400">{data.class_comparison.attendance_vs_class.student}% / {data.class_comparison.attendance_vs_class.class_avg}%</span>
              </div>
              <div className="h-2.5 rounded-full bg-slate-900 border border-slate-800 overflow-hidden">
                <div className="h-full bg-cyan-500" style={{ width: `${Math.min(100, Math.max(0, data.class_comparison.attendance_vs_class.student))}%` }} />
              </div>
            </div>
          </div>
          <div className="inline-flex px-3 py-1 rounded-full bg-blue-600/15 border border-blue-500/30 text-blue-300 text-xs font-black uppercase tracking-widest">
            You are in the top {topPercent}% of your class
          </div>
          <div className="pt-2">
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-500 mb-2">Grade vs Class</p>
            <div className="flex items-center gap-2">
              <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest ${getGradeClass(String(data.class_comparison.grade_vs_class.student_grade))}`}>
                You: {data.class_comparison.grade_vs_class.student_grade}
              </span>
              <span className="text-slate-500 text-xs font-black uppercase">vs</span>
              <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest ${getGradeClass(String(data.class_comparison.grade_vs_class.most_common_grade))}`}>
                Class Mode: {data.class_comparison.grade_vs_class.most_common_grade}
              </span>
            </div>
          </div>
        </div>

        <div className="glass-panel p-6 rounded-3xl border border-white/5 shadow-xl space-y-4">
          <h3 className="text-xs font-black uppercase tracking-widest text-slate-500">ML Risk Prediction</h3>
          <div className="flex items-center justify-between">
            <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest ${getRiskClass(data.predictions.risk.risk_level)}`}>
              {data.predictions.risk.risk_level} Risk
            </span>
            <span className="text-blue-400 text-sm font-black">{(data.predictions.risk.pass_probability * 100).toFixed(1)}% pass probability</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <span className={`px-2 py-1 rounded-lg text-[10px] font-black uppercase tracking-widest text-center ${getRiskClass(attendanceRisk)}`}>
              Attendance: {attendanceRisk}
            </span>
            <span className={`px-2 py-1 rounded-lg text-[10px] font-black uppercase tracking-widest text-center ${getRiskClass(gradeRisk)}`}>
              Grades: {gradeRisk}
            </span>
            <span className={`px-2 py-1 rounded-lg text-[10px] font-black uppercase tracking-widest text-center ${getRiskClass(otherRisk)}`}>
              Other: {otherRisk}
            </span>
            <span className={`px-2 py-1 rounded-lg text-[10px] font-black uppercase tracking-widest text-center ${getRiskClass(modelRisk)}`}>
              Model: {modelRisk}
            </span>
          </div>
          <div className="h-2.5 rounded-full bg-slate-900 border border-slate-800 overflow-hidden">
            <div className={`h-full ${data.predictions.risk.risk_level === 'High' ? 'bg-red-500' : data.predictions.risk.risk_level === 'Medium' ? 'bg-yellow-500' : 'bg-green-500'}`} style={{ width: `${Math.max(0, Math.min(100, data.predictions.risk.pass_probability * 100))}%` }} />
          </div>
          {typeof data.predictions.risk.model_pass_probability === 'number' && (
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">
              Raw model pass probability: {(data.predictions.risk.model_pass_probability * 100).toFixed(1)}%
            </p>
          )}
          <div className="space-y-2">
            {data.predictions.risk.top_risk_factors.slice(0, 3).map((factor, index) => (
              <div key={`${factor}-${index}`} className="bg-slate-900/60 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-slate-300">
                {factor}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-panel p-6 rounded-3xl border border-white/5 shadow-xl space-y-4">
          <h3 className="text-xs font-black uppercase tracking-widest text-slate-500">Grade Prediction</h3>
          <div className="text-4xl font-black text-white italic">{data.predictions.grade.predicted_grade}</div>
          <div className="space-y-2">
            {gradeOrder.map((grade) => {
              const pct = (data.predictions.grade.grade_probabilities[grade] || 0) * 100;
              return (
                <div key={grade}>
                  <div className="flex items-center justify-between text-[11px] font-black uppercase tracking-widest text-slate-500 mb-1">
                    <span>{grade}</span>
                    <span className="text-blue-400">{pct.toFixed(1)}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-900 border border-slate-800 overflow-hidden">
                    <div className="h-full bg-blue-500" style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="glass-panel p-6 rounded-3xl border border-white/5 shadow-xl space-y-4">
          <h3 className="text-xs font-black uppercase tracking-widest text-slate-500">Performance Forecast</h3>
          <div className="grid grid-cols-2 gap-4">
            <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4">
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Predicted Average</p>
              <p className="text-3xl font-black text-white mt-2">{data.predictions.performance.predicted_average.toFixed(2)}</p>
            </div>
            <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4">
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Trend</p>
              <p className="text-lg font-black text-blue-300 mt-3">{data.predictions.performance.performance_trend}</p>
            </div>
          </div>
          <div className="p-4 bg-blue-500/10 border border-blue-500/25 rounded-2xl text-blue-100 text-sm">
            {data.predictions.performance.study_recommendation}
          </div>
        </div>
      </div>

      <div className="glass-panel p-6 rounded-3xl border border-white/5 shadow-xl">
        <h3 className="text-xs font-black uppercase tracking-widest text-slate-500 mb-4">Personalized Recommendations</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {recommendationCards.map((card) => (
            <div key={card.key} className={`rounded-2xl border p-4 ${card.tone}`}>
              <div className="flex items-center gap-3 mb-2">
                <i className={`fas ${card.icon}`}></i>
                <p className="text-sm font-black uppercase tracking-wider">{card.title}</p>
              </div>
              <p className="text-sm">{card.text}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="glass-panel p-6 rounded-3xl border border-white/5 shadow-xl">
        <h3 className="text-xs font-black uppercase tracking-widest text-slate-500 mb-4">Grade Comparison Snapshot</h3>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={[
                { label: 'Your Avg', value: data.class_comparison.student_average },
                { label: 'Class Avg', value: data.class_comparison.class_average },
                { label: 'Attendance', value: data.class_comparison.attendance_vs_class.student }
              ]}
            >
              <CartesianGrid strokeDasharray="3 3" stroke={chartGrid} />
              <XAxis dataKey="label" stroke={axisColor} />
              <YAxis domain={[0, 100]} stroke={axisColor} />
              <Tooltip />
              <Legend />
              <Bar dataKey="value" fill="#14b8a6" radius={[8, 8, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
};

export default StudentDashboard;
