import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { useAuth } from '../context/AuthContext';

interface HighRiskStudent {
  roll_no: string;
  grade: string;
  attendance: number;
  risk_level: 'High' | 'Medium' | 'Low' | string;
  attendance_risk: 'High' | 'Medium' | 'Low' | string;
  grade_risk: 'High' | 'Medium' | 'Low' | string;
  other_factors_risk: 'High' | 'Medium' | 'Low' | string;
  top_risk_factor: string;
}

interface TeacherDashboardPayload {
  total_students: number;
  grade_distribution: Record<string, number>;
  pass_rate: number;
  high_risk_students: HighRiskStudent[];
  high_risk_count: number;
  avg_attendance: number;
  avg_marks: number;
  below_75_attendance: number;
  stress_distribution: {
    low: number;
    medium: number;
    high: number;
  };
}

interface TeacherStudentRow {
  roll_no: string;
  attendance: number;
  average: number;
  grade: string;
  risk_level: 'High' | 'Medium' | 'Low' | string;
  attendance_risk: 'High' | 'Medium' | 'Low' | string;
  grade_risk: 'High' | 'Medium' | 'Low' | string;
  other_factors_risk: 'High' | 'Medium' | 'Low' | string;
  pass_fail: string;
}

interface TeacherStudentsResponse {
  total: number;
  page: number;
  students: TeacherStudentRow[];
}

interface StudentDashboardPayload {
  roll_no: string;
  personal_data: {
    attendance: number;
    average: number;
    grade: string;
    pass_fail: string;
    sem1_marks: number;
    sem2_marks: number;
    sem3_marks: number;
    sem4_marks: number;
  };
  predictions: {
    risk: {
      risk_level: string;
      pass_probability: number;
      model_pass_probability?: number;
      top_risk_factors: string[];
      recommendations: string[];
      risk_breakdown?: {
        attendance_risk: string;
        grade_risk: string;
        other_factors_risk: string;
        model_risk: string;
      };
    };
    grade: {
      predicted_grade: string;
      grade_probabilities: Record<string, number>;
      shap_top_factors: string[];
    };
    performance: {
      predicted_average: number;
      performance_trend: string;
      study_recommendation: string;
    };
  };
  class_comparison: {
    student_average: number;
    class_average: number;
    student_percentile: number;
    attendance_vs_class: {
      student: number;
      class_avg: number;
    };
  };
  alert_educator: boolean;
}

const chartGrid = 'rgba(148,163,184,0.15)';
const axisColor = '#94a3b8';
const gradeOrder = ['O', 'A+', 'A', 'B+', 'B', 'C', 'F'];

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
      // Try next candidate.
    }
  }
  throw new Error('Cannot reach backend on port 8001.');
};

const riskClass = (risk: string) => {
  const normalized = String(risk || '').toLowerCase();
  if (normalized === 'high') return 'bg-red-500/20 text-red-300 border border-red-500/30';
  if (normalized === 'medium') return 'bg-yellow-500/20 text-yellow-300 border border-yellow-500/30';
  return 'bg-green-500/20 text-green-300 border border-green-500/30';
};

const normalizeRisk = (value?: string) => {
  const normalized = String(value || '').trim().toLowerCase();
  if (normalized === 'high') return 'High';
  if (normalized === 'medium') return 'Medium';
  if (normalized === 'low') return 'Low';
  return '';
};

const deriveAttendanceRisk = (attendance: number) => {
  if (attendance < 75) return 'High';
  if (attendance < 85) return 'Medium';
  return 'Low';
};

const deriveGradeRisk = (average: number) => {
  if (average < 50) return 'High';
  if (average < 65) return 'Medium';
  return 'Low';
};

const TeacherDashboard: React.FC = () => {
  const { role, logout } = useAuth();
  const [dashboard, setDashboard] = useState<TeacherDashboardPayload | null>(null);
  const [tableData, setTableData] = useState<TeacherStudentsResponse | null>(null);
  const [page, setPage] = useState(1);
  const [riskFilter, setRiskFilter] = useState<'All' | 'High' | 'Medium' | 'Low'>('All');
  const [gradeFilter, setGradeFilter] = useState<'All' | 'O' | 'A+' | 'A' | 'B+' | 'B' | 'C' | 'F'>('All');
  const [searchRollNo, setSearchRollNo] = useState('');
  const [searchedStudent, setSearchedStudent] = useState<StudentDashboardPayload | null>(null);
  const [selectedStudent, setSelectedStudent] = useState<StudentDashboardPayload | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [tableLoading, setTableLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tableError, setTableError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const fetchDashboard = async () => {
      setIsLoading(true);
      setError(null);
      try {
        const baseUrl = await resolveApiBase();
        const response = await fetch(`${baseUrl}/api/teacher/dashboard`);
        if (!response.ok) throw new Error(`Failed to load teacher dashboard (${response.status}).`);
        const payload = (await response.json()) as TeacherDashboardPayload;
        if (!cancelled) setDashboard(payload);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to load teacher dashboard.';
        if (!cancelled) setError(message);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    fetchDashboard();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    const fetchTable = async () => {
      setTableLoading(true);
      setTableError(null);
      try {
        const baseUrl = await resolveApiBase();
        const params = new URLSearchParams({
          page: String(page),
          limit: '20',
          risk_filter: riskFilter,
          grade_filter: gradeFilter
        });
        const response = await fetch(`${baseUrl}/api/teacher/students?${params.toString()}`);
        if (!response.ok) throw new Error(`Failed to load student table (${response.status}).`);
        const payload = (await response.json()) as TeacherStudentsResponse;
        if (!cancelled) setTableData(payload);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to load students.';
        if (!cancelled) setTableError(message);
      } finally {
        if (!cancelled) setTableLoading(false);
      }
    };

    fetchTable();
    return () => {
      cancelled = true;
    };
  }, [page, riskFilter, gradeFilter]);

  const gradeChartData = useMemo(() => {
    if (!dashboard) return [];
    return gradeOrder.map((grade) => ({
      grade,
      count: dashboard.grade_distribution[grade] || 0
    }));
  }, [dashboard]);

  const stressChartData = useMemo(() => {
    if (!dashboard) return [];
    return [
      { label: 'Low', value: dashboard.stress_distribution.low, color: '#22c55e' },
      { label: 'Medium', value: dashboard.stress_distribution.medium, color: '#f59e0b' },
      { label: 'High', value: dashboard.stress_distribution.high, color: '#ef4444' }
    ];
  }, [dashboard]);

  const attendanceDistData = useMemo(() => {
    if (!dashboard) return [];
    return [
      { label: 'Below 75%', value: dashboard.below_75_attendance, color: '#ef4444' },
      { label: '75% and Above', value: Math.max(0, dashboard.total_students - dashboard.below_75_attendance), color: '#22c55e' }
    ];
  }, [dashboard]);

  const fetchStudentDetails = async (rollNo: string, mode: 'search' | 'modal') => {
    const normalized = String(rollNo || '').trim().toUpperCase();
    if (!normalized) return;

    try {
      const baseUrl = await resolveApiBase();
      const response = await fetch(`${baseUrl}/api/student/${encodeURIComponent(normalized)}/dashboard`);
      if (!response.ok) throw new Error(`Student ${normalized} not found (${response.status}).`);
      const payload = (await response.json()) as StudentDashboardPayload;
      if (mode === 'search') {
        setSearchedStudent(payload);
      } else {
        setSelectedStudent(payload);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to fetch student details.';
      setTableError(message);
    }
  };

  const handleSearch = async () => {
    await fetchStudentDetails(searchRollNo, 'search');
  };

  const searchedAttendanceRisk = searchedStudent
    ? normalizeRisk(searchedStudent.predictions.risk.risk_breakdown?.attendance_risk) ||
      deriveAttendanceRisk(searchedStudent.personal_data.attendance)
    : '';
  const searchedGradeRisk = searchedStudent
    ? normalizeRisk(searchedStudent.predictions.risk.risk_breakdown?.grade_risk) ||
      deriveGradeRisk(searchedStudent.personal_data.average)
    : '';
  const selectedAttendanceRisk = selectedStudent
    ? normalizeRisk(selectedStudent.predictions.risk.risk_breakdown?.attendance_risk) ||
      deriveAttendanceRisk(selectedStudent.personal_data.attendance)
    : '';
  const selectedGradeRisk = selectedStudent
    ? normalizeRisk(selectedStudent.predictions.risk.risk_breakdown?.grade_risk) ||
      deriveGradeRisk(selectedStudent.personal_data.average)
    : '';
  const selectedOtherRisk = selectedStudent
    ? normalizeRisk(selectedStudent.predictions.risk.risk_breakdown?.other_factors_risk) ||
      normalizeRisk(selectedStudent.predictions.risk.risk_level) ||
      'Low'
    : '';
  const selectedModelRisk = selectedStudent
    ? normalizeRisk(selectedStudent.predictions.risk.risk_breakdown?.model_risk) ||
      normalizeRisk(selectedStudent.predictions.risk.risk_level) ||
      'Low'
    : '';

  if (role !== 'teacher') {
    return (
      <div className="glass-panel p-8 rounded-3xl border border-yellow-500/30 bg-yellow-950/20 text-yellow-200 text-sm font-bold">
        Teacher dashboard is only available for teacher accounts.
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="glass-panel p-10 rounded-[2.5rem] border border-white/5 shadow-2xl text-center text-slate-400 font-black uppercase tracking-widest text-xs">
        <i className="fas fa-spinner fa-spin mr-2"></i>
        Loading teacher dashboard...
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

  if (!dashboard) return null;

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4">
      <div className="glass-panel p-8 rounded-[2.5rem] border border-white/5 shadow-2xl">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h2 className="text-3xl font-black text-white italic uppercase tracking-tight">Teacher Dashboard</h2>
            <p className="text-slate-500 text-xs font-black uppercase tracking-widest mt-2">Class-wide monitoring and intervention control panel</p>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <span className="px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest bg-blue-500/20 text-blue-300 border border-blue-500/30">
              Total {dashboard.total_students}
            </span>
            <span className="px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest bg-red-500/20 text-red-300 border border-red-500/30">
              High Risk {dashboard.high_risk_count}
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
          <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Total Students</p>
          <p className="text-4xl font-black mt-2 text-white">{dashboard.total_students}</p>
        </div>
        <div className="glass-panel p-6 rounded-3xl border border-white/5 shadow-xl">
          <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Pass Rate</p>
          <p className="text-4xl font-black mt-2 text-green-400">{dashboard.pass_rate.toFixed(1)}%</p>
        </div>
        <div className="glass-panel p-6 rounded-3xl border border-white/5 shadow-xl">
          <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">High Risk Count</p>
          <button
            onClick={() => document.getElementById('risk-table')?.scrollIntoView({ behavior: 'smooth' })}
            className="text-4xl font-black mt-2 text-red-400 hover:text-red-300 transition-all"
          >
            {dashboard.high_risk_count}
          </button>
        </div>
        <div className="glass-panel p-6 rounded-3xl border border-white/5 shadow-xl">
          <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Avg Attendance</p>
          <p className="text-4xl font-black mt-2 text-blue-400">{dashboard.avg_attendance.toFixed(2)}%</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-panel p-6 rounded-3xl border border-white/5 shadow-xl">
          <h3 className="text-xs font-black uppercase tracking-widest text-slate-500 mb-4">Grade Distribution</h3>
          <div className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={gradeChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke={chartGrid} />
                <XAxis dataKey="grade" stroke={axisColor} />
                <YAxis stroke={axisColor} />
                <Tooltip />
                <Legend />
                <Bar dataKey="count" radius={[8, 8, 0, 0]}>
                  {gradeChartData.map((entry) => (
                    <Cell
                      key={entry.grade}
                      fill={entry.grade === 'O' || entry.grade === 'A+' ? '#22c55e' : entry.grade === 'A' || entry.grade === 'B+' ? '#3b82f6' : entry.grade === 'B' || entry.grade === 'C' ? '#f59e0b' : '#ef4444'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="glass-panel p-6 rounded-3xl border border-white/5 shadow-xl">
          <h3 className="text-xs font-black uppercase tracking-widest text-slate-500 mb-4">Class Performance Charts</h3>
          <div className="grid grid-cols-1 gap-6">
            <div className="h-36">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={attendanceDistData}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chartGrid} />
                  <XAxis dataKey="label" stroke={axisColor} />
                  <YAxis stroke={axisColor} />
                  <Tooltip />
                  <Bar dataKey="value" radius={[8, 8, 0, 0]}>
                    {attendanceDistData.map((entry) => (
                      <Cell key={entry.label} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="h-36">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stressChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chartGrid} />
                  <XAxis dataKey="label" stroke={axisColor} />
                  <YAxis stroke={axisColor} />
                  <Tooltip />
                  <Bar dataKey="value" radius={[8, 8, 0, 0]}>
                    {stressChartData.map((entry) => (
                      <Cell key={entry.label} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>

      <div id="risk-table" className="glass-panel p-6 rounded-3xl border border-white/5 shadow-xl space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <h3 className="text-xs font-black uppercase tracking-widest text-slate-500">At-Risk Students Table</h3>
          <div className="flex flex-wrap gap-3">
            <select
              value={riskFilter}
              onChange={(e) => { setRiskFilter(e.target.value as 'All' | 'High' | 'Medium' | 'Low'); setPage(1); }}
              className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
            >
              <option value="All">Risk: All</option>
              <option value="High">Risk: High</option>
              <option value="Medium">Risk: Medium</option>
              <option value="Low">Risk: Low</option>
            </select>
            <select
              value={gradeFilter}
              onChange={(e) => { setGradeFilter(e.target.value as 'All' | 'O' | 'A+' | 'A' | 'B+' | 'B' | 'C' | 'F'); setPage(1); }}
              className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
            >
              <option value="All">Grade: All</option>
              {gradeOrder.map((grade) => <option key={grade} value={grade}>{grade}</option>)}
            </select>
          </div>
        </div>

        {tableError && (
          <div className="p-4 rounded-xl border border-red-500/30 bg-red-950/20 text-red-300 text-xs font-bold">
            {tableError}
          </div>
        )}

        <div className="overflow-x-auto rounded-2xl border border-white/5">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-900/60 text-slate-500 font-black uppercase tracking-widest">
              <tr>
                <th className="p-3">RollNo</th>
                <th className="p-3">Attendance</th>
                <th className="p-3">Average</th>
                <th className="p-3">Grade</th>
                <th className="p-3">Overall Risk</th>
                <th className="p-3">Attendance Risk</th>
                <th className="p-3">Grade Risk</th>
                <th className="p-3">Other Risk</th>
                <th className="p-3">Top Risk Factor</th>
              </tr>
            </thead>
            <tbody>
              {(tableData?.students || []).map((student) => {
                const overallRisk = normalizeRisk(student.risk_level) || deriveGradeRisk(student.average);
                const attendanceRisk = normalizeRisk(student.attendance_risk) || deriveAttendanceRisk(student.attendance);
                const gradeRisk = normalizeRisk(student.grade_risk) || deriveGradeRisk(student.average);
                const otherRisk = normalizeRisk(student.other_factors_risk) || overallRisk;

                return (
                  <tr key={student.roll_no} className="border-t border-white/5 text-slate-300">
                    <td className="p-3">
                      <button
                        onClick={() => fetchStudentDetails(student.roll_no, 'modal')}
                        className="text-blue-400 hover:text-blue-300 font-black"
                      >
                        {student.roll_no}
                      </button>
                    </td>
                    <td className="p-3">{student.attendance}%</td>
                    <td className="p-3">{student.average}</td>
                    <td className="p-3">{student.grade}</td>
                    <td className="p-3">
                      <span className={`px-2 py-1 rounded-full text-[10px] font-black uppercase tracking-widest ${riskClass(overallRisk)}`}>
                        {overallRisk}
                      </span>
                    </td>
                    <td className="p-3">
                      <span className={`px-2 py-1 rounded-full text-[10px] font-black uppercase tracking-widest ${riskClass(attendanceRisk)}`}>
                        {attendanceRisk}
                      </span>
                    </td>
                    <td className="p-3">
                      <span className={`px-2 py-1 rounded-full text-[10px] font-black uppercase tracking-widest ${riskClass(gradeRisk)}`}>
                        {gradeRisk}
                      </span>
                    </td>
                    <td className="p-3">
                      <span className={`px-2 py-1 rounded-full text-[10px] font-black uppercase tracking-widest ${riskClass(otherRisk)}`}>
                        {otherRisk}
                      </span>
                    </td>
                    <td className="p-3">
                      {dashboard.high_risk_students.find((x) => x.roll_no === student.roll_no)?.top_risk_factor || '-'}
                    </td>
                  </tr>
                );
              })}
              {!tableLoading && (tableData?.students || []).length === 0 && (
                <tr>
                  <td colSpan={9} className="p-6 text-center text-slate-500 font-bold uppercase tracking-widest">No students match the selected filters.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between">
          <button
            onClick={() => setPage((prev) => Math.max(1, prev - 1))}
            disabled={page <= 1}
            className="px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-black uppercase tracking-widest disabled:opacity-40"
          >
            Prev
          </button>
          <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Page {page}</p>
          <button
            onClick={() => setPage((prev) => prev + 1)}
            disabled={!!tableData && page * 20 >= tableData.total}
            className="px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-black uppercase tracking-widest disabled:opacity-40"
          >
            Next
          </button>
        </div>
      </div>

      <div className="glass-panel p-6 rounded-3xl border border-white/5 shadow-xl space-y-4">
        <h3 className="text-xs font-black uppercase tracking-widest text-slate-500">Student Search</h3>
        <div className="flex flex-col md:flex-row gap-3">
          <input
            type="text"
            value={searchRollNo}
            onChange={(e) => setSearchRollNo(e.target.value.toUpperCase())}
            placeholder="Search by RollNo (e.g. STU1000)"
            className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-sm text-white"
          />
          <button
            onClick={handleSearch}
            className="px-5 py-3 rounded-xl bg-blue-600 text-white text-xs font-black uppercase tracking-widest hover:bg-blue-500 transition-all"
          >
            Search
          </button>
        </div>

        {searchedStudent && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-4">
            <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4">
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">RollNo</p>
              <p className="text-lg font-black text-white mt-2">{searchedStudent.roll_no}</p>
            </div>
            <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4">
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Grade</p>
              <p className="text-lg font-black text-white mt-2">{searchedStudent.personal_data.grade}</p>
            </div>
            <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4">
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Risk Level</p>
              <p className="text-lg font-black text-white mt-2">{searchedStudent.predictions.risk.risk_level}</p>
            </div>
            <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4">
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Predicted Avg</p>
              <p className="text-lg font-black text-white mt-2">{searchedStudent.predictions.performance.predicted_average.toFixed(2)}</p>
            </div>
            <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4">
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Attendance Risk</p>
              <p className="text-lg font-black text-white mt-2">{searchedAttendanceRisk || '-'}</p>
            </div>
            <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4">
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Grade Risk</p>
              <p className="text-lg font-black text-white mt-2">{searchedGradeRisk || '-'}</p>
            </div>
          </div>
        )}
      </div>

      {selectedStudent && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-3xl glass-panel border border-white/10 rounded-3xl p-6 space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h4 className="text-lg font-black text-white italic uppercase">Student Detail: {selectedStudent.roll_no}</h4>
              <button
                onClick={() => setSelectedStudent(null)}
                className="px-3 py-1 rounded-lg bg-slate-900 border border-slate-700 text-white text-xs font-black uppercase"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4">
                <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Attendance</p>
                <p className="text-2xl font-black text-white mt-2">{selectedStudent.personal_data.attendance}%</p>
              </div>
              <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4">
                <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Average</p>
                <p className="text-2xl font-black text-white mt-2">{selectedStudent.personal_data.average.toFixed(2)}</p>
              </div>
              <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4">
                <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Risk</p>
                <p className="text-2xl font-black text-white mt-2">{selectedStudent.predictions.risk.risk_level}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-3">
                <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Attendance Risk</p>
                <p className="text-sm font-black text-white mt-1">{selectedAttendanceRisk || '-'}</p>
              </div>
              <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-3">
                <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Grade Risk</p>
                <p className="text-sm font-black text-white mt-1">{selectedGradeRisk || '-'}</p>
              </div>
              <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-3">
                <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Other Risk</p>
                <p className="text-sm font-black text-white mt-1">{selectedOtherRisk || '-'}</p>
              </div>
              <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-3">
                <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Model Risk</p>
                <p className="text-sm font-black text-white mt-1">{selectedModelRisk || '-'}</p>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Top Risk Factors</p>
              {selectedStudent.predictions.risk.top_risk_factors.slice(0, 3).map((factor, index) => (
                <div key={`${factor}-${index}`} className="bg-slate-900/60 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-slate-300">
                  {factor}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default TeacherDashboard;
