export type RiskLevel = 'High' | 'Medium' | 'Low';
export type GradeLabel = 'O' | 'A+' | 'A' | 'B+' | 'B' | 'C' | 'F';

export interface StudentInputBase {
  student_id: string;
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
  resources?: number;
  extracurricular?: number;
  internet?: number;
  gender?: number;
  age?: number;
  learning_style?: number;
  edu_tech?: number;
}

export interface RiskRequest extends StudentInputBase {}
export interface GradeRequest extends StudentInputBase {}
export interface PerformanceRequest extends StudentInputBase {}
export interface PredictAllRequest extends StudentInputBase {}

export interface RiskResponse {
  student_id: string;
  risk_level: RiskLevel;
  pass_probability: number;
  confidence: number;
  model_pass_probability?: number;
  model_risk_level?: RiskLevel;
  risk_breakdown?: {
    attendance_risk: RiskLevel;
    grade_risk: RiskLevel;
    other_factors_risk: RiskLevel;
    model_risk: RiskLevel;
    overall_risk_score: number;
    comparison: {
      attendance_vs_class: { student: number; class_average: number };
      average_vs_class: { student: number; class_average: number };
    };
    other_factor_signals: string[];
  };
  top_risk_factors: string[];
  recommendations: string[];
  alert_educator: boolean;
}

export interface GradeResponse {
  student_id: string;
  predicted_grade: GradeLabel;
  predicted_average: number;
  confidence: number;
  grade_probabilities: Record<GradeLabel, number>;
  improvement_tip: string;
  shap_top_factors: string[];
}

export interface PerformanceResponse {
  student_id: string;
  predicted_average: number;
  predicted_total_marks: number;
  performance_trend: 'Improving' | 'Stable' | 'Declining';
  percentile_estimate: number;
  study_recommendation: string;
}

export interface PredictAllResponse {
  student_id: string;
  risk: RiskResponse;
  grade: GradeResponse;
  performance: PerformanceResponse;
  overall_summary: string;
  alert_educator: boolean;
}

export interface GradeDistributionPoint {
  grade: GradeLabel;
  count: number;
}

export interface AttendanceVsAveragePoint {
  attendance_bucket: string;
  average_grade: number;
}

export interface StudyHoursPerformancePoint {
  study_hours: number;
  average_marks: number;
}

export interface RiskLevelDistributionPoint {
  risk_level: RiskLevel;
  count: number;
}

export interface StressVsAveragePoint {
  stress_level: number;
  average_marks: number;
}

export interface DashboardTrends {
  grade_distribution: GradeDistributionPoint[];
  attendance_vs_average_grade: AttendanceVsAveragePoint[];
  study_hours_vs_performance: StudyHoursPerformancePoint[];
  risk_level_distribution: RiskLevelDistributionPoint[];
  stress_level_vs_average_marks: StressVsAveragePoint[];
}

export interface DatasetStats {
  shape: {
    rows: number;
    columns: number;
  };
  dtypes: Record<string, string>;
  null_counts: Record<string, number>;
  grade_distribution: Record<string, { count: number; percentage: number }>;
  pass_fail_distribution: Record<string, { count: number; percentage: number }>;
  attendance_below_75_count: number;
  top_correlated_with_average: Record<string, number>;
  quick_feature_importance: Record<string, number>;
  feature_columns: string[];
}

export interface AlertRequest {
  students: RiskRequest[];
}

export interface AlertItem {
  student_id: string;
  risk_level: RiskLevel;
  pass_probability: number;
  top_risk_factors: string[];
}

export interface AlertResponse {
  total_students: number;
  alerts_count: number;
  alerts: AlertItem[];
}
