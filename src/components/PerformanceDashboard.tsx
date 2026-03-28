import React, { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { getDashboardTrends } from '../services/mlService';
import { DashboardTrends } from '../types/mlTypes';

const riskColors: Record<string, string> = {
  High: '#ef4444',
  Medium: '#f59e0b',
  Low: '#22c55e'
};

const chartGrid = 'rgba(148,163,184,0.15)';
const axisColor = '#94a3b8';

const PerformanceDashboard: React.FC = () => {
  const [data, setData] = useState<DashboardTrends | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchDashboardData = async () => {
      setIsLoading(true);
      setError(null);
      try {
        const response = await getDashboardTrends();
        setData(response);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to load dashboard.';
        setError(message);
      } finally {
        setIsLoading(false);
      }
    };

    fetchDashboardData();
  }, []);

  if (isLoading) {
    return (
      <div className="glass-panel p-10 rounded-[2.5rem] border border-white/5 shadow-2xl text-center text-slate-400 font-black uppercase tracking-widest text-xs">
        <i className="fas fa-spinner fa-spin mr-2"></i>
        Loading dashboard trends...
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

  if (!data) {
    return null;
  }

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-panel p-6 rounded-3xl border border-white/5 shadow-xl">
          <h3 className="text-xs font-black uppercase tracking-widest text-slate-500 mb-4">Grade Distribution</h3>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.grade_distribution}>
                <CartesianGrid strokeDasharray="3 3" stroke={chartGrid} />
                <XAxis dataKey="grade" stroke={axisColor} />
                <YAxis stroke={axisColor} />
                <Tooltip />
                <Legend />
                <Bar dataKey="count" fill="#3b82f6" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="glass-panel p-6 rounded-3xl border border-white/5 shadow-xl">
          <h3 className="text-xs font-black uppercase tracking-widest text-slate-500 mb-4">Attendance Buckets vs Average Grade</h3>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.attendance_vs_average_grade}>
                <CartesianGrid strokeDasharray="3 3" stroke={chartGrid} />
                <XAxis dataKey="attendance_bucket" stroke={axisColor} />
                <YAxis stroke={axisColor} />
                <Tooltip />
                <Legend />
                <Bar dataKey="average_grade" fill="#06b6d4" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="glass-panel p-6 rounded-3xl border border-white/5 shadow-xl">
          <h3 className="text-xs font-black uppercase tracking-widest text-slate-500 mb-4">Study Hours vs Performance</h3>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.study_hours_vs_performance}>
                <CartesianGrid strokeDasharray="3 3" stroke={chartGrid} />
                <XAxis dataKey="study_hours" stroke={axisColor} />
                <YAxis stroke={axisColor} />
                <Tooltip />
                <Legend />
                <Line type="monotone" dataKey="average_marks" stroke="#8b5cf6" strokeWidth={3} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="glass-panel p-6 rounded-3xl border border-white/5 shadow-xl">
          <h3 className="text-xs font-black uppercase tracking-widest text-slate-500 mb-4">Risk Level Distribution</h3>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data.risk_level_distribution}
                  dataKey="count"
                  nameKey="risk_level"
                  innerRadius={60}
                  outerRadius={100}
                  paddingAngle={5}
                >
                  {data.risk_level_distribution.map((entry) => (
                    <Cell key={entry.risk_level} fill={riskColors[entry.risk_level] || '#3b82f6'} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="glass-panel p-6 rounded-3xl border border-white/5 shadow-xl">
        <h3 className="text-xs font-black uppercase tracking-widest text-slate-500 mb-4">Stress Level vs Average Marks</h3>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data.stress_level_vs_average_marks}>
              <CartesianGrid strokeDasharray="3 3" stroke={chartGrid} />
              <XAxis dataKey="stress_level" stroke={axisColor} />
              <YAxis stroke={axisColor} />
              <Tooltip />
              <Legend />
              <Bar dataKey="average_marks" fill="#14b8a6" radius={[8, 8, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
};

export default PerformanceDashboard;
