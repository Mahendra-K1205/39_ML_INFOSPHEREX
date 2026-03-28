from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any, Dict, List, Optional

import joblib
import numpy as np
import pandas as pd
import shap
import uvicorn
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from scipy.stats import percentileofscore
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    mean_absolute_error,
    mean_squared_error,
    r2_score,
    roc_auc_score,
)
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler
from xgboost import XGBClassifier, XGBRegressor


DATASET_PATH = Path(r"c:\Users\ranga\OneDrive\Desktop\DATASET_HACKATHON.xlsx")
MODEL_RISK_PATH = Path("model_risk.pkl")
MODEL_GRADE_PATH = Path("model_grade.pkl")
MODEL_AVG_PATH = Path("model_avg.pkl")
SCALER_PATH = Path("scaler.pkl")
STATS_CACHE_PATH = Path("dataset_stats_cache.json")
LMS_STORE_PATH = Path("lms_store.json")
DROP_COLUMNS = ["RollNo", "Total_Marks", "FinalGrade"]
GRADE_ENCODING = {"F": 0, "C": 1, "B": 2, "B+": 3, "A": 4, "A+": 5, "O": 6}
GRADE_DECODING = {value: key for key, value in GRADE_ENCODING.items()}
GRADE_DISPLAY_ORDER = ["O", "A+", "A", "B+", "B", "C", "F"]
PASS_FAIL_ENCODING = {"Pass": 1, "Fail": 0}

REQUEST_TO_FEATURE = {
    "study_hours": "StudyHours",
    "attendance": "Attendance",
    "assignment_completion": "AssignmentCompletion",
    "exam_score": "ExamScore",
    "motivation": "Motivation",
    "stress_level": "StressLevel",
    "discussions": "Discussions",
    "online_courses": "OnlineCourses",
    "sem1_marks": "Sem1_Marks",
    "sem2_marks": "Sem2_Marks",
    "sem3_marks": "Sem3_Marks",
    "sem4_marks": "Sem4_Marks",
    "resources": "Resources",
    "extracurricular": "Extracurricular",
    "internet": "Internet",
    "gender": "Gender",
    "age": "Age",
    "learning_style": "LearningStyle",
    "edu_tech": "EduTech",
}

REASON_MESSAGES = {
    "Attendance": "Attendance below 75% threshold",
    "StressLevel": "High stress impacting performance",
    "StudyHours": "Insufficient weekly study hours",
    "AssignmentCompletion": "Low assignment completion rate",
    "ExamScore": "Poor exam performance",
    "Motivation": "Low motivation affecting outcomes",
}


class StudentInputBase(BaseModel):
    student_id: str = "STU000"
    study_hours: float = Field(..., ge=5, le=44)
    attendance: float = Field(..., ge=60, le=100)
    assignment_completion: float = Field(..., ge=50, le=100)
    exam_score: float = Field(..., ge=40, le=100)
    motivation: float = Field(..., ge=0, le=2)
    stress_level: float = Field(..., ge=0, le=2)
    discussions: float = Field(..., ge=0, le=20)
    online_courses: float = Field(..., ge=0, le=20)
    sem1_marks: float = Field(..., ge=30, le=100)
    sem2_marks: float = Field(..., ge=30, le=100)
    sem3_marks: float = Field(..., ge=30, le=100)
    sem4_marks: float = Field(..., ge=30, le=100)
    resources: Optional[float] = Field(default=None, ge=0, le=2)
    extracurricular: Optional[float] = Field(default=None, ge=0, le=1)
    internet: Optional[float] = Field(default=None, ge=0, le=1)
    gender: Optional[float] = Field(default=None, ge=0, le=1)
    age: Optional[float] = Field(default=None, ge=18, le=29)
    learning_style: Optional[float] = Field(default=None, ge=0, le=3)
    edu_tech: Optional[float] = Field(default=None, ge=0, le=1)


class RiskRequest(StudentInputBase):
    pass


class GradeRequest(StudentInputBase):
    pass


class PerformanceRequest(StudentInputBase):
    pass


class PredictAllRequest(StudentInputBase):
    pass


class AlertBatchRequest(BaseModel):
    students: List[RiskRequest]


class LoginPayload(BaseModel):
    role: str
    user_id: str


app = FastAPI(title="MITM EduOS ML API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_origin_regex=r"^https?://.*$",
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


DATASET_DF: pd.DataFrame = pd.DataFrame()
FEATURE_COLUMNS: List[str] = []
FEATURE_DEFAULTS: Dict[str, float] = {}
AVERAGE_DISTRIBUTION: np.ndarray = np.array([])
DATASET_STATS_CACHE: Dict[str, Any] = {}

SCALER: Optional[StandardScaler] = None
MODEL_RISK: Optional[XGBClassifier] = None
MODEL_GRADE: Optional[XGBClassifier] = None
MODEL_AVG: Optional[XGBRegressor] = None

EXPLAINER_RISK: Optional[shap.TreeExplainer] = None
EXPLAINER_GRADE: Optional[shap.TreeExplainer] = None
EXPLAINER_AVG: Optional[shap.TreeExplainer] = None

RISK_PASS_CLASS_INDEX = 0
MODEL_READY = False
STUDENT_IDS: set[str] = set()
LMS_STORE: Dict[str, List[Dict[str, Any]]] = {
    "notes": [],
    "attendance": [],
    "marks": [],
    "syllabus": [],
}


def _model_dump(model: BaseModel) -> Dict[str, Any]:
    if hasattr(model, "model_dump"):
        return model.model_dump()
    return model.dict()


def _print_header(title: str) -> None:
    print("\n" + "=" * 18 + f" {title} " + "=" * 18)


def _format_distribution(series: pd.Series) -> Dict[str, Dict[str, float]]:
    total = float(series.sum())
    result: Dict[str, Dict[str, float]] = {}
    for label, count in series.items():
        percentage = (float(count) / total) * 100 if total else 0.0
        result[str(label)] = {"count": int(count), "percentage": round(percentage, 2)}
    return result


def _normalize_usn(value: Any) -> str:
    return str(value or "").strip().upper()


def _refresh_student_ids(df: pd.DataFrame) -> None:
    global STUDENT_IDS
    id_column: Optional[str] = None
    for candidate in ["RollNo", "USN", "usn", "student_id"]:
        if candidate in df.columns:
            id_column = candidate
            break

    if id_column is None:
        STUDENT_IDS = set()
        return

    normalized = [_normalize_usn(value) for value in df[id_column].tolist()]
    STUDENT_IDS = {value for value in normalized if value}


def _normalize_lms_records(records: Any, kind: str) -> List[Dict[str, Any]]:
    if not isinstance(records, list):
        return []

    normalized_rows: List[Dict[str, Any]] = []
    for row in records:
        if not isinstance(row, dict):
            continue

        normalized = dict(row)
        row_id = str(normalized.get("id") or "").strip()
        if not row_id:
            row_id = f"{kind}_{len(normalized_rows) + 1}"
        normalized["id"] = row_id

        if kind in {"attendance", "marks"}:
            normalized["usn"] = _normalize_usn(normalized.get("usn"))

        if kind == "attendance":
            normalized["subject"] = str(normalized.get("subject") or "").strip()
            normalized["dateRange"] = str(normalized.get("dateRange") or "Recent Block").strip()
            try:
                normalized["classesConducted"] = int(float(normalized.get("classesConducted", 0)))
            except (TypeError, ValueError):
                normalized["classesConducted"] = 0
            try:
                normalized["classesAttended"] = int(float(normalized.get("classesAttended", 0)))
            except (TypeError, ValueError):
                normalized["classesAttended"] = 0

        if kind == "marks":
            normalized["subject"] = str(normalized.get("subject") or "").strip()
            normalized["internal1"] = str(normalized.get("internal1") or "").strip()
            normalized["internal2"] = str(normalized.get("internal2") or "").strip()
            normalized["internal3"] = str(normalized.get("internal3") or "").strip()

        if kind == "notes":
            normalized["title"] = str(normalized.get("title") or "").strip()
            normalized["subject"] = str(normalized.get("subject") or "").strip()
            normalized["branch"] = str(normalized.get("branch") or "").strip()
            normalized["semester"] = str(normalized.get("semester") or "").strip()
            normalized["fileName"] = str(normalized.get("fileName") or "").strip()
            normalized["fileData"] = str(normalized.get("fileData") or "")
            normalized["fileType"] = str(normalized.get("fileType") or "")

        if kind == "syllabus":
            normalized["branch"] = str(normalized.get("branch") or "").strip()
            normalized["semester"] = str(normalized.get("semester") or "").strip()
            normalized["subject"] = str(normalized.get("subject") or "").strip()
            normalized["subjectCode"] = str(normalized.get("subjectCode") or "").strip()
            normalized["content"] = str(normalized.get("content") or "")

        normalized_rows.append(normalized)

    return normalized_rows


def _coerce_lms_store(payload: Any) -> Dict[str, List[Dict[str, Any]]]:
    source = payload if isinstance(payload, dict) else {}
    return {
        "notes": _normalize_lms_records(source.get("notes"), "notes"),
        "attendance": _normalize_lms_records(source.get("attendance"), "attendance"),
        "marks": _normalize_lms_records(source.get("marks"), "marks"),
        "syllabus": _normalize_lms_records(source.get("syllabus"), "syllabus"),
    }


def _save_lms_store() -> None:
    with LMS_STORE_PATH.open("w", encoding="utf-8") as f:
        json.dump(LMS_STORE, f)


def _load_lms_store() -> None:
    global LMS_STORE
    if LMS_STORE_PATH.exists():
        try:
            with LMS_STORE_PATH.open("r", encoding="utf-8") as f:
                LMS_STORE = _coerce_lms_store(json.load(f))
        except (json.JSONDecodeError, OSError, TypeError):
            LMS_STORE = _coerce_lms_store({})
    else:
        LMS_STORE = _coerce_lms_store({})
        _save_lms_store()


def _mapped_reason(feature: str, raw_value: float) -> Optional[str]:
    if feature == "Attendance" and raw_value < 75:
        return REASON_MESSAGES["Attendance"]
    if feature == "StressLevel" and raw_value >= 1:
        return REASON_MESSAGES["StressLevel"]
    if feature == "StudyHours" and raw_value < 20:
        return REASON_MESSAGES["StudyHours"]
    if feature == "AssignmentCompletion" and raw_value < 70:
        return REASON_MESSAGES["AssignmentCompletion"]
    if feature == "ExamScore" and raw_value < 60:
        return REASON_MESSAGES["ExamScore"]
    if feature == "Motivation" and raw_value <= 0:
        return REASON_MESSAGES["Motivation"]
    return None


def _risk_level_from_probability(pass_probability: float) -> str:
    if pass_probability < 0.40:
        return "High"
    if pass_probability < 0.70:
        return "Medium"
    return "Low"


def _risk_level_from_attendance(attendance: float) -> str:
    if attendance < 75:
        return "High"
    if attendance < 85:
        return "Medium"
    return "Low"


def _bounded_pass_probability_by_attendance(pass_probability: float, attendance: float) -> float:
    # Keep probability output aligned with hackathon policy risk bands.
    bounded_probability = float(pass_probability)
    if attendance < 75:
        bounded_probability = min(bounded_probability, 0.5499)
    elif attendance < 85:
        bounded_probability = min(max(bounded_probability, 0.55), 0.8499)
    else:
        bounded_probability = max(bounded_probability, 0.85)
    return max(0.0, min(1.0, bounded_probability))


def _risk_score(level: str) -> float:
    normalized = str(level or "Low").strip().title()
    if normalized == "High":
        return 2.0
    if normalized == "Medium":
        return 1.0
    return 0.0


def _risk_level_from_score(score: float) -> str:
    if score >= 1.20:
        return "High"
    if score >= 0.60:
        return "Medium"
    return "Low"


def _risk_level_from_average(average_marks: float, class_average: float) -> str:
    gap = float(class_average) - float(average_marks)
    if average_marks < 50 or gap > 20:
        return "High"
    if average_marks < 65 or gap > 10:
        return "Medium"
    return "Low"


def _other_factors_risk(
    study_hours: float,
    assignment_completion: float,
    exam_score: float,
    stress_level: float,
    motivation: float,
    discussions: float,
    class_study_hours: float,
) -> tuple[str, List[str]]:
    score = 0.0
    signals: List[str] = []

    if exam_score < 60:
        score += 1.5
        signals.append("Exam score below 60 benchmark")
    if assignment_completion < 70:
        score += 1.0
        signals.append("Assignment completion below 70%")
    if study_hours < max(18.0, class_study_hours - 2.0):
        score += 1.0
        signals.append("Study hours below class trend")
    if stress_level >= 2:
        score += 1.0
        signals.append("High stress level")
    elif stress_level >= 1:
        score += 0.5
        signals.append("Moderate stress level")
    if motivation <= 0:
        score += 1.0
        signals.append("Low motivation signal")
    if discussions < 2:
        score += 0.5
        signals.append("Low academic discussion engagement")

    if score >= 2.5:
        return "High", signals
    if score >= 1.0:
        return "Medium", signals
    return "Low", signals


def _calibrate_pass_probability(model_pass_probability: float, overall_risk_level: str, risk_score: float) -> float:
    # Blend model output with composite risk score so displayed probability aligns with holistic risk.
    base_by_score = max(0.05, min(0.99, 0.92 - (0.22 * risk_score)))
    blended = (0.30 * float(model_pass_probability)) + (0.70 * base_by_score)

    if overall_risk_level == "High":
        blended = min(blended, 0.5499)
    elif overall_risk_level == "Medium":
        blended = min(max(blended, 0.55), 0.8499)
    else:
        blended = max(blended, 0.85)

    return max(0.0, min(1.0, blended))


def _build_risk_breakdown(
    attendance: float,
    average_marks: float,
    study_hours: float,
    assignment_completion: float,
    exam_score: float,
    stress_level: float,
    motivation: float,
    discussions: float,
    model_pass_probability: float,
) -> Dict[str, Any]:
    class_attendance = _to_float(DATASET_DF["Attendance"].mean(), 2) if not DATASET_DF.empty else 80.0
    class_average = _to_float(DATASET_DF["Average"].mean(), 2) if not DATASET_DF.empty else 70.0
    class_study_hours = _to_float(DATASET_DF["StudyHours"].mean(), 2) if not DATASET_DF.empty else 20.0

    attendance_risk = _risk_level_from_attendance(attendance)
    grade_risk = _risk_level_from_average(average_marks, class_average)
    other_factors_risk, other_signals = _other_factors_risk(
        study_hours=study_hours,
        assignment_completion=assignment_completion,
        exam_score=exam_score,
        stress_level=stress_level,
        motivation=motivation,
        discussions=discussions,
        class_study_hours=class_study_hours,
    )
    model_risk_level = _risk_level_from_probability(model_pass_probability)

    composite_score = (
        (0.35 * _risk_score(attendance_risk))
        + (0.35 * _risk_score(grade_risk))
        + (0.20 * _risk_score(other_factors_risk))
        + (0.10 * _risk_score(model_risk_level))
    )
    overall_risk_level = _risk_level_from_score(composite_score)
    calibrated_pass_probability = _calibrate_pass_probability(
        model_pass_probability=model_pass_probability,
        overall_risk_level=overall_risk_level,
        risk_score=composite_score,
    )

    return {
        "overall_risk_level": overall_risk_level,
        "composite_score": round(composite_score, 4),
        "calibrated_pass_probability": round(calibrated_pass_probability, 4),
        "attendance_risk": attendance_risk,
        "grade_risk": grade_risk,
        "other_factors_risk": other_factors_risk,
        "model_risk_level": model_risk_level,
        "model_pass_probability": round(float(model_pass_probability), 4),
        "comparison": {
            "attendance_vs_class": {
                "student": _to_float(attendance, 2),
                "class_average": class_attendance,
            },
            "average_vs_class": {
                "student": _to_float(average_marks, 2),
                "class_average": class_average,
            },
        },
        "other_factor_signals": other_signals[:4],
    }


def _recommendations_from_factors(factors: List[str]) -> List[str]:
    recommendations: List[str] = []
    for factor in factors:
        if factor == REASON_MESSAGES["Attendance"]:
            recommendations.append("Raise attendance to at least 75% by attending every upcoming class.")
        elif factor == REASON_MESSAGES["StressLevel"]:
            recommendations.append("Set a weekly stress-management routine and reduce overload before exams.")
        elif factor == REASON_MESSAGES["StudyHours"]:
            recommendations.append("Increase study time to at least 22 focused hours each week.")
        elif factor == REASON_MESSAGES["AssignmentCompletion"]:
            recommendations.append("Complete pending assignments and maintain at least 80% completion.")
        elif factor == REASON_MESSAGES["ExamScore"]:
            recommendations.append("Prioritize exam-style practice papers and revision of weak topics.")
        elif factor == REASON_MESSAGES["Motivation"]:
            recommendations.append("Use short daily goals and mentor check-ins to improve motivation.")

    if not recommendations:
        recommendations.append("Maintain your current preparation pace and keep revising consistently.")
    return recommendations[:3]


def _ensure_models_ready() -> None:
    if not MODEL_READY:
        raise HTTPException(status_code=503, detail="Models are not trained yet. Please retry in a few seconds.")


def _ensure_dataset_ready() -> None:
    if DATASET_DF.empty:
        raise HTTPException(status_code=503, detail="Dataset is not loaded yet. Please retry in a few seconds.")


def _find_student_row(roll_no: str) -> tuple[str, Optional[pd.Series]]:
    _ensure_dataset_ready()
    normalized_roll_no = _normalize_usn(roll_no)
    if not normalized_roll_no:
        return "", None

    match = DATASET_DF.loc[
        DATASET_DF["RollNo"].astype(str).str.upper() == normalized_roll_no
    ]
    if match.empty:
        return normalized_roll_no, None
    return normalized_roll_no, match.iloc[0]


def _to_int(value: Any) -> int:
    if pd.isna(value):
        return 0
    return int(round(float(value)))


def _to_float(value: Any, digits: int = 2) -> float:
    if pd.isna(value):
        return 0.0
    return round(float(value), digits)


def _student_row_to_personal_data(roll_no: str, row: pd.Series) -> Dict[str, Any]:
    return {
        "roll_no": roll_no,
        "study_hours": _to_int(row.get("StudyHours", 0)),
        "attendance": _to_int(row.get("Attendance", 0)),
        "assignment_completion": _to_int(row.get("AssignmentCompletion", 0)),
        "exam_score": _to_int(row.get("ExamScore", 0)),
        "motivation": _to_int(row.get("Motivation", 0)),
        "stress_level": _to_int(row.get("StressLevel", 0)),
        "discussions": _to_int(row.get("Discussions", 0)),
        "online_courses": _to_int(row.get("OnlineCourses", 0)),
        "sem1_marks": _to_int(row.get("Sem1_Marks", 0)),
        "sem2_marks": _to_int(row.get("Sem2_Marks", 0)),
        "sem3_marks": _to_int(row.get("Sem3_Marks", 0)),
        "sem4_marks": _to_int(row.get("Sem4_Marks", 0)),
        "average": _to_float(row.get("Average", 0.0), 2),
        "grade": str(row.get("Grade", "")),
        "pass_fail": str(row.get("Pass_Fail", "")),
    }


def _predict_all_from_student_row(roll_no: str, row: pd.Series) -> Dict[str, Any]:
    payload: Dict[str, Any] = {"student_id": roll_no}
    for request_key, feature_name in REQUEST_TO_FEATURE.items():
        value = row.get(feature_name, None)
        if value is None or pd.isna(value):
            continue
        payload[request_key] = float(value)

    request = PredictAllRequest(**payload)
    prediction = _predict_all(request)
    prediction["student_id"] = roll_no
    return prediction


def _top_risk_factor_from_row(row: pd.Series) -> str:
    attendance = _to_int(row.get("Attendance", 0))
    stress_level = _to_int(row.get("StressLevel", 0))
    study_hours = _to_int(row.get("StudyHours", 0))
    assignment_completion = _to_int(row.get("AssignmentCompletion", 0))
    exam_score = _to_int(row.get("ExamScore", 0))

    if attendance < 75:
        return f"Attendance {attendance}% below threshold"
    if exam_score < 60:
        return f"Exam score {exam_score} below benchmark"
    if assignment_completion < 70:
        return f"Assignment completion {assignment_completion}% below target"
    if study_hours < 20:
        return f"Study hours {study_hours}/week below target"
    if stress_level >= 1:
        return "Elevated stress impacting outcomes"
    return "Multiple performance indicators need attention"


def _compute_risk_labels_for_dataset() -> List[str]:
    _ensure_models_ready()
    return [entry["overall_risk_level"] for entry in _compute_risk_breakdowns_for_dataset()]


def _compute_risk_breakdowns_for_dataset() -> List[Dict[str, Any]]:
    _ensure_models_ready()
    _ensure_dataset_ready()

    if MODEL_RISK is None or SCALER is None:
        raise HTTPException(status_code=500, detail="Risk model unavailable.")

    all_x = DATASET_DF[FEATURE_COLUMNS]
    all_x_scaled = pd.DataFrame(SCALER.transform(all_x), columns=FEATURE_COLUMNS)
    pass_probabilities = MODEL_RISK.predict_proba(all_x_scaled)[:, RISK_PASS_CLASS_INDEX]

    breakdowns: List[Dict[str, Any]] = []
    for (_, row), model_prob in zip(DATASET_DF.iterrows(), pass_probabilities):
        current_average = _to_float(
            np.mean(
                [
                    _to_float(row.get("Sem1_Marks", 0), 2),
                    _to_float(row.get("Sem2_Marks", 0), 2),
                    _to_float(row.get("Sem3_Marks", 0), 2),
                    _to_float(row.get("Sem4_Marks", 0), 2),
                ]
            ),
            2,
        )
        breakdown = _build_risk_breakdown(
            attendance=_to_float(row.get("Attendance", 0), 2),
            average_marks=current_average,
            study_hours=_to_float(row.get("StudyHours", 0), 2),
            assignment_completion=_to_float(row.get("AssignmentCompletion", 0), 2),
            exam_score=_to_float(row.get("ExamScore", 0), 2),
            stress_level=_to_float(row.get("StressLevel", 0), 2),
            motivation=_to_float(row.get("Motivation", 0), 2),
            discussions=_to_float(row.get("Discussions", 0), 2),
            model_pass_probability=float(model_prob),
        )
        breakdowns.append(breakdown)

    return breakdowns


def _extract_shap_vector(shap_values: Any, predicted_class: Optional[int] = None) -> np.ndarray:
    if isinstance(shap_values, list):
        index = predicted_class if predicted_class is not None else 0
        return np.asarray(shap_values[index])[0]

    arr = np.asarray(shap_values)
    if arr.ndim == 1:
        return arr
    if arr.ndim == 2:
        return arr[0]
    if arr.ndim == 3:
        if predicted_class is None:
            return arr[0, :, 0] if arr.shape[-1] > 1 else arr[0, :, 0]
        if arr.shape[1] <= 10:
            return arr[0, predicted_class, :]
        return arr[0, :, predicted_class]
    return arr.flatten()


def _top_shap_reasons(
    model_key: str,
    x_scaled: pd.DataFrame,
    x_raw: pd.DataFrame,
    predicted_class: Optional[int] = None,
) -> List[str]:
    if model_key == "risk":
        explainer = EXPLAINER_RISK
    elif model_key == "grade":
        explainer = EXPLAINER_GRADE
    else:
        explainer = EXPLAINER_AVG

    if explainer is None:
        return []

    shap_values = explainer.shap_values(x_scaled)
    vector = _extract_shap_vector(shap_values, predicted_class)
    ranked_indices = np.argsort(np.abs(vector))[::-1]

    reasons: List[str] = []
    used = set()
    for idx in ranked_indices:
        feature_name = FEATURE_COLUMNS[int(idx)]
        raw_value = float(x_raw.iloc[0][feature_name])
        reason = _mapped_reason(feature_name, raw_value)
        if reason and reason not in used:
            reasons.append(reason)
            used.add(reason)
        if len(reasons) == 3:
            break

    if len(reasons) < 3:
        for idx in ranked_indices:
            feature_name = FEATURE_COLUMNS[int(idx)]
            fallback_reason = f"{feature_name} significantly influenced this prediction"
            if fallback_reason not in used:
                reasons.append(fallback_reason)
                used.add(fallback_reason)
            if len(reasons) == 3:
                break
    return reasons


def _build_feature_row(payload: StudentInputBase) -> pd.DataFrame:
    values = _model_dump(payload)
    row: Dict[str, float] = {feature: float(FEATURE_DEFAULTS[feature]) for feature in FEATURE_COLUMNS}
    for request_key, feature_name in REQUEST_TO_FEATURE.items():
        current_value = values.get(request_key, None)
        if current_value is not None and feature_name in row:
            normalized = float(current_value)
            if feature_name in {"Discussions", "Extracurricular", "Internet", "Gender", "EduTech"}:
                normalized = 1.0 if normalized >= 1 else 0.0
            row[feature_name] = normalized
    return pd.DataFrame([row], columns=FEATURE_COLUMNS)


def _risk_response(payload: StudentInputBase) -> Dict[str, Any]:
    _ensure_models_ready()
    if MODEL_RISK is None or SCALER is None:
        raise HTTPException(status_code=500, detail="Risk model unavailable.")

    x_raw = _build_feature_row(payload)
    x_scaled = pd.DataFrame(SCALER.transform(x_raw), columns=FEATURE_COLUMNS)

    probabilities = MODEL_RISK.predict_proba(x_scaled)[0]
    raw_pass_probability = float(probabilities[RISK_PASS_CLASS_INDEX])
    current_average = float(np.mean([payload.sem1_marks, payload.sem2_marks, payload.sem3_marks, payload.sem4_marks]))

    breakdown = _build_risk_breakdown(
        attendance=float(payload.attendance),
        average_marks=current_average,
        study_hours=float(payload.study_hours),
        assignment_completion=float(payload.assignment_completion),
        exam_score=float(payload.exam_score),
        stress_level=float(payload.stress_level),
        motivation=float(payload.motivation),
        discussions=float(payload.discussions),
        model_pass_probability=raw_pass_probability,
    )

    risk_level = str(breakdown["overall_risk_level"])
    pass_probability = float(breakdown["calibrated_pass_probability"])

    top_factors = _top_shap_reasons("risk", x_scaled, x_raw, predicted_class=RISK_PASS_CLASS_INDEX)
    if breakdown["attendance_risk"] in {"High", "Medium"} and REASON_MESSAGES["Attendance"] not in top_factors:
        top_factors.insert(0, REASON_MESSAGES["Attendance"])
    if breakdown["grade_risk"] in {"High", "Medium"}:
        grade_reason = "Semester average below class benchmark"
        if grade_reason not in top_factors:
            top_factors.append(grade_reason)
    for signal in breakdown.get("other_factor_signals", []):
        if signal not in top_factors:
            top_factors.append(signal)
        if len(top_factors) >= 5:
            break
    top_factors = top_factors[:5]

    recommendations = _recommendations_from_factors(top_factors)
    alert_educator = risk_level == "High" or pass_probability < 0.55

    return {
        "student_id": payload.student_id,
        "risk_level": risk_level,
        "pass_probability": round(pass_probability, 4),
        "confidence": round(pass_probability, 4),
        "model_pass_probability": round(raw_pass_probability, 4),
        "model_risk_level": str(breakdown["model_risk_level"]),
        "risk_breakdown": {
            "attendance_risk": str(breakdown["attendance_risk"]),
            "grade_risk": str(breakdown["grade_risk"]),
            "other_factors_risk": str(breakdown["other_factors_risk"]),
            "model_risk": str(breakdown["model_risk_level"]),
            "overall_risk_score": float(breakdown["composite_score"]),
            "comparison": breakdown["comparison"],
            "other_factor_signals": breakdown["other_factor_signals"],
        },
        "top_risk_factors": top_factors,
        "recommendations": recommendations,
        "alert_educator": alert_educator,
    }


def _grade_response(payload: StudentInputBase) -> Dict[str, Any]:
    _ensure_models_ready()
    if MODEL_GRADE is None or MODEL_AVG is None or SCALER is None:
        raise HTTPException(status_code=500, detail="Grade models unavailable.")

    x_raw = _build_feature_row(payload)
    x_scaled = pd.DataFrame(SCALER.transform(x_raw), columns=FEATURE_COLUMNS)

    probabilities = MODEL_GRADE.predict_proba(x_scaled)[0]
    class_order = list(MODEL_GRADE.classes_)
    encoded_prediction = int(class_order[int(np.argmax(probabilities))])
    predicted_grade = GRADE_DECODING[encoded_prediction]
    confidence = float(np.max(probabilities))
    predicted_average = float(MODEL_AVG.predict(x_scaled)[0])

    grade_prob_map = {GRADE_DECODING[int(cls)]: float(probabilities[idx]) for idx, cls in enumerate(class_order)}
    ordered_grade_probs = {
        label: round(grade_prob_map.get(label, 0.0), 4) for label in GRADE_DISPLAY_ORDER
    }

    shap_top_factors = _top_shap_reasons("grade", x_scaled, x_raw, predicted_class=encoded_prediction)
    improvement_tip = (
        "Focus on attendance and exam practice to move toward the next grade band."
        if predicted_grade in {"B+", "B", "C", "F"}
        else "Maintain consistency and strengthen revision to secure this performance band."
    )

    return {
        "student_id": payload.student_id,
        "predicted_grade": predicted_grade,
        "predicted_average": round(predicted_average, 2),
        "confidence": round(confidence, 4),
        "grade_probabilities": ordered_grade_probs,
        "improvement_tip": improvement_tip,
        "shap_top_factors": shap_top_factors,
    }


def _performance_response(payload: StudentInputBase) -> Dict[str, Any]:
    _ensure_models_ready()
    if MODEL_AVG is None or SCALER is None:
        raise HTTPException(status_code=500, detail="Performance model unavailable.")

    x_raw = _build_feature_row(payload)
    x_scaled = pd.DataFrame(SCALER.transform(x_raw), columns=FEATURE_COLUMNS)

    predicted_average = float(MODEL_AVG.predict(x_scaled)[0])
    predicted_total_marks = predicted_average * 4.0
    baseline_average = float(
        np.mean([payload.sem1_marks, payload.sem2_marks, payload.sem3_marks, payload.sem4_marks])
    )

    if predicted_average > baseline_average + 2:
        performance_trend = "Improving"
    elif predicted_average < baseline_average - 2:
        performance_trend = "Declining"
    else:
        performance_trend = "Stable"

    percentile_estimate = int(round(percentileofscore(AVERAGE_DISTRIBUTION, predicted_average, kind="mean")))
    study_recommendation = (
        "Increase structured revision and weekly mock tests."
        if performance_trend == "Declining"
        else "Stay consistent with current preparation and periodic revision."
    )

    return {
        "student_id": payload.student_id,
        "predicted_average": round(predicted_average, 2),
        "predicted_total_marks": round(predicted_total_marks, 2),
        "performance_trend": performance_trend,
        "percentile_estimate": percentile_estimate,
        "study_recommendation": study_recommendation,
    }


def _predict_all(payload: PredictAllRequest) -> Dict[str, Any]:
    risk = _risk_response(payload)
    grade = _grade_response(payload)
    performance = _performance_response(payload)

    alert_educator = bool(risk["alert_educator"])
    overall_summary = (
        f"{payload.student_id} is in {risk['risk_level']} risk band, expected grade {grade['predicted_grade']}, "
        f"and predicted average {performance['predicted_average']}."
    )

    return {
        "student_id": payload.student_id,
        "risk": {
            "risk_level": risk["risk_level"],
            "pass_probability": risk["pass_probability"],
            "confidence": risk["confidence"],
            "model_pass_probability": risk["model_pass_probability"],
            "model_risk_level": risk["model_risk_level"],
            "risk_breakdown": risk["risk_breakdown"],
            "top_risk_factors": risk["top_risk_factors"],
            "recommendations": risk["recommendations"],
            "alert_educator": risk["alert_educator"],
        },
        "grade": {
            "predicted_grade": grade["predicted_grade"],
            "predicted_average": grade["predicted_average"],
            "confidence": grade["confidence"],
            "grade_probabilities": grade["grade_probabilities"],
            "improvement_tip": grade["improvement_tip"],
            "shap_top_factors": grade["shap_top_factors"],
        },
        "performance": {
            "predicted_average": performance["predicted_average"],
            "predicted_total_marks": performance["predicted_total_marks"],
            "performance_trend": performance["performance_trend"],
            "percentile_estimate": performance["percentile_estimate"],
            "study_recommendation": performance["study_recommendation"],
        },
        "overall_summary": overall_summary,
        "alert_educator": alert_educator,
    }


def _dashboard_trends() -> Dict[str, Any]:
    _ensure_models_ready()
    if DATASET_DF.empty or MODEL_RISK is None or SCALER is None:
        raise HTTPException(status_code=500, detail="Dashboard data unavailable.")

    grade_dist = (
        DATASET_DF["Grade"].value_counts().reindex(GRADE_DISPLAY_ORDER, fill_value=0).astype(int).to_dict()
    )
    grade_distribution = [{"grade": grade, "count": int(count)} for grade, count in grade_dist.items()]

    bucket_df = DATASET_DF.copy()
    bucket_df["attendance_bucket"] = pd.cut(
        bucket_df["Attendance"],
        bins=[60, 70, 75, 80, 85, 90, 101],
        labels=["60-69", "70-74", "75-79", "80-84", "85-89", "90-100"],
        right=False,
        include_lowest=True,
    )
    attendance_vs_average = (
        bucket_df.groupby("attendance_bucket", observed=False)["Average"]
        .mean()
        .reset_index()
        .rename(columns={"Average": "average_grade"})
    )
    attendance_vs_average["average_grade"] = attendance_vs_average["average_grade"].fillna(0.0)
    attendance_vs_average["attendance_bucket"] = attendance_vs_average["attendance_bucket"].astype(str)
    attendance_vs_average = attendance_vs_average.to_dict(orient="records")

    study_vs_performance = (
        DATASET_DF.groupby("StudyHours", observed=False)["Average"]
        .mean()
        .reset_index()
        .rename(columns={"StudyHours": "study_hours", "Average": "average_marks"})
        .to_dict(orient="records")
    )

    risk_labels = pd.Series(_compute_risk_labels_for_dataset())
    risk_distribution = [
        {"risk_level": level, "count": int(count)}
        for level, count in risk_labels.value_counts().reindex(["High", "Medium", "Low"], fill_value=0).items()
    ]

    stress_vs_marks = (
        DATASET_DF.groupby("StressLevel", observed=False)["Average"]
        .mean()
        .reset_index()
        .rename(columns={"StressLevel": "stress_level", "Average": "average_marks"})
        .to_dict(orient="records")
    )

    return {
        "grade_distribution": grade_distribution,
        "attendance_vs_average_grade": attendance_vs_average,
        "study_hours_vs_performance": study_vs_performance,
        "risk_level_distribution": risk_distribution,
        "stress_level_vs_average_marks": stress_vs_marks,
    }


def _run_training_pipeline() -> None:
    global DATASET_DF
    global FEATURE_COLUMNS, FEATURE_DEFAULTS, AVERAGE_DISTRIBUTION, DATASET_STATS_CACHE
    global SCALER, MODEL_RISK, MODEL_GRADE, MODEL_AVG
    global EXPLAINER_RISK, EXPLAINER_GRADE, EXPLAINER_AVG, MODEL_READY, RISK_PASS_CLASS_INDEX, STUDENT_IDS

    if not DATASET_PATH.exists():
        raise FileNotFoundError(f"Dataset not found at: {DATASET_PATH}")

    cached_artifacts_exist = all(
        path.exists() for path in [MODEL_RISK_PATH, MODEL_GRADE_PATH, MODEL_AVG_PATH, SCALER_PATH]
    )
    force_retrain = os.getenv("FORCE_RETRAIN", "0") == "1"

    if cached_artifacts_exist and not force_retrain:
        print("\nLoading cached artifacts from disk (set FORCE_RETRAIN=1 to retrain).")
        df = pd.read_excel(DATASET_PATH)
        DATASET_DF = df.copy()
        _refresh_student_ids(DATASET_DF)
        AVERAGE_DISTRIBUTION = DATASET_DF["Average"].to_numpy()

        _print_header("EDA - DATASET SHAPE + DTYPES")
        print("Shape:", df.shape)
        print("\nDtypes:\n", df.dtypes.to_string())

        _print_header("EDA - NULL COUNTS")
        print(df.isnull().sum().to_string())

        grade_counts = df["Grade"].value_counts().reindex(GRADE_DISPLAY_ORDER, fill_value=0)
        pass_counts = df["Pass_Fail"].value_counts().reindex(["Pass", "Fail"], fill_value=0)
        below_attendance_threshold = int((df["Attendance"] < 75).sum())

        _print_header("EDA - GRADE DISTRIBUTION (%)")
        for grade, count in grade_counts.items():
            pct = (count / len(df)) * 100
            print(f"{grade}: {count} ({pct:.2f}%)")

        _print_header("EDA - PASS_FAIL DISTRIBUTION (%)")
        for label, count in pass_counts.items():
            pct = (count / len(df)) * 100
            print(f"{label}: {count} ({pct:.2f}%)")

        _print_header("EDA - ATTENDANCE ALERT")
        print(f"Students below 75% attendance: {below_attendance_threshold}")

        numeric_df = df.select_dtypes(include=[np.number])
        correlation_top10 = (
            numeric_df.corr(numeric_only=True)["Average"]
            .drop(labels=["Average"], errors="ignore")
            .abs()
            .sort_values(ascending=False)
            .head(10)
        )
        _print_header("EDA - TOP 10 CORRELATED FEATURES WITH AVERAGE")
        print(correlation_top10.to_string())

        encoded_df = df.drop(columns=DROP_COLUMNS).copy()
        encoded_df["GradeEncoded"] = encoded_df["Grade"].map(GRADE_ENCODING)
        encoded_df["PassFailEncoded"] = encoded_df["Pass_Fail"].map(PASS_FAIL_ENCODING)

        FEATURE_COLUMNS = [
            column
            for column in encoded_df.columns
            if column not in {"Average", "Grade", "Pass_Fail", "GradeEncoded", "PassFailEncoded"}
        ]
        FEATURE_DEFAULTS = encoded_df[FEATURE_COLUMNS].median(numeric_only=True).to_dict()

        rf_feature_model = RandomForestRegressor(n_estimators=150, random_state=42, n_jobs=1)
        rf_feature_model.fit(encoded_df[FEATURE_COLUMNS], encoded_df["Average"])
        rf_importance = (
            pd.Series(rf_feature_model.feature_importances_, index=FEATURE_COLUMNS)
            .sort_values(ascending=False)
            .head(10)
        )
        _print_header("EDA - RANDOM FOREST QUICK FEATURE IMPORTANCE")
        print(rf_importance.to_string())

        SCALER = joblib.load(SCALER_PATH)
        MODEL_RISK = joblib.load(MODEL_RISK_PATH)
        MODEL_GRADE = joblib.load(MODEL_GRADE_PATH)
        MODEL_AVG = joblib.load(MODEL_AVG_PATH)

        risk_class_order = list(MODEL_RISK.classes_)
        RISK_PASS_CLASS_INDEX = risk_class_order.index(1)

        _print_header("SHAP EXPLAINERS")
        EXPLAINER_RISK = shap.TreeExplainer(MODEL_RISK)
        EXPLAINER_GRADE = shap.TreeExplainer(MODEL_GRADE)
        EXPLAINER_AVG = shap.TreeExplainer(MODEL_AVG)
        print("Initialized SHAP explainers for risk, grade, and performance models.")

        if STATS_CACHE_PATH.exists():
            with STATS_CACHE_PATH.open("r", encoding="utf-8") as f:
                DATASET_STATS_CACHE = json.load(f)
        else:
            DATASET_STATS_CACHE = {
                "shape": {"rows": int(df.shape[0]), "columns": int(df.shape[1])},
                "dtypes": {column: str(dtype) for column, dtype in df.dtypes.items()},
                "null_counts": {column: int(value) for column, value in df.isnull().sum().to_dict().items()},
                "grade_distribution": _format_distribution(grade_counts),
                "pass_fail_distribution": _format_distribution(pass_counts),
                "attendance_below_75_count": below_attendance_threshold,
                "top_correlated_with_average": {k: float(v) for k, v in correlation_top10.to_dict().items()},
                "quick_feature_importance": {k: float(v) for k, v in rf_importance.to_dict().items()},
                "feature_columns": FEATURE_COLUMNS,
            }

        MODEL_READY = True
        _print_header("STARTUP COMPLETE")
        print("Cached models loaded and API is ready.")
        return

    print("\nLoading dataset from:", DATASET_PATH)
    df = pd.read_excel(DATASET_PATH)
    DATASET_DF = df.copy()
    _refresh_student_ids(DATASET_DF)
    AVERAGE_DISTRIBUTION = DATASET_DF["Average"].to_numpy()

    _print_header("EDA - DATASET SHAPE + DTYPES")
    print("Shape:", df.shape)
    print("\nDtypes:\n", df.dtypes.to_string())

    _print_header("EDA - NULL COUNTS")
    print(df.isnull().sum().to_string())

    grade_counts = df["Grade"].value_counts().reindex(GRADE_DISPLAY_ORDER, fill_value=0)
    pass_counts = df["Pass_Fail"].value_counts().reindex(["Pass", "Fail"], fill_value=0)
    below_attendance_threshold = int((df["Attendance"] < 75).sum())

    _print_header("EDA - GRADE DISTRIBUTION (%)")
    for grade, count in grade_counts.items():
        pct = (count / len(df)) * 100
        print(f"{grade}: {count} ({pct:.2f}%)")

    _print_header("EDA - PASS_FAIL DISTRIBUTION (%)")
    for label, count in pass_counts.items():
        pct = (count / len(df)) * 100
        print(f"{label}: {count} ({pct:.2f}%)")

    _print_header("EDA - ATTENDANCE ALERT")
    print(f"Students below 75% attendance: {below_attendance_threshold}")

    numeric_df = df.select_dtypes(include=[np.number])
    correlation_top10 = (
        numeric_df.corr(numeric_only=True)["Average"]
        .drop(labels=["Average"], errors="ignore")
        .abs()
        .sort_values(ascending=False)
        .head(10)
    )
    _print_header("EDA - TOP 10 CORRELATED FEATURES WITH AVERAGE")
    print(correlation_top10.to_string())

    encoded_df = df.drop(columns=DROP_COLUMNS).copy()
    encoded_df["GradeEncoded"] = encoded_df["Grade"].map(GRADE_ENCODING)
    encoded_df["PassFailEncoded"] = encoded_df["Pass_Fail"].map(PASS_FAIL_ENCODING)

    FEATURE_COLUMNS = [
        column
        for column in encoded_df.columns
        if column not in {"Average", "Grade", "Pass_Fail", "GradeEncoded", "PassFailEncoded"}
    ]
    FEATURE_DEFAULTS = encoded_df[FEATURE_COLUMNS].median(numeric_only=True).to_dict()

    rf_feature_model = RandomForestRegressor(n_estimators=150, random_state=42, n_jobs=1)
    rf_feature_model.fit(encoded_df[FEATURE_COLUMNS], encoded_df["Average"])
    rf_importance = (
        pd.Series(rf_feature_model.feature_importances_, index=FEATURE_COLUMNS).sort_values(ascending=False).head(10)
    )

    _print_header("EDA - RANDOM FOREST QUICK FEATURE IMPORTANCE")
    print(rf_importance.to_string())

    x = encoded_df[FEATURE_COLUMNS]
    y_grade = encoded_df["GradeEncoded"].astype(int)
    y_pass = encoded_df["PassFailEncoded"].astype(int)
    y_avg = encoded_df["Average"].astype(float)

    x_train_raw, x_test_raw, y_grade_train, y_grade_test = train_test_split(
        x,
        y_grade,
        test_size=0.2,
        random_state=42,
        stratify=y_grade,
    )
    y_pass_train = y_pass.loc[x_train_raw.index]
    y_pass_test = y_pass.loc[x_test_raw.index]
    y_avg_train = y_avg.loc[x_train_raw.index]
    y_avg_test = y_avg.loc[x_test_raw.index]

    SCALER = StandardScaler()
    x_train = pd.DataFrame(
        SCALER.fit_transform(x_train_raw),
        columns=FEATURE_COLUMNS,
        index=x_train_raw.index,
    )
    x_test = pd.DataFrame(
        SCALER.transform(x_test_raw),
        columns=FEATURE_COLUMNS,
        index=x_test_raw.index,
    )

    _print_header("PREPROCESSING SHAPES")
    print("After preprocessing:", encoded_df.shape)
    print("X_train:", x_train.shape, "| X_test:", x_test.shape)

    MODEL_RISK = XGBClassifier(
        objective="binary:logistic",
        random_state=42,
        max_depth=6,
        n_estimators=200,
        learning_rate=0.05,
        subsample=0.9,
        colsample_bytree=0.9,
        eval_metric="logloss",
        scale_pos_weight=42,
    )
    MODEL_RISK.fit(x_train, y_pass_train)

    risk_predictions = MODEL_RISK.predict(x_test)
    risk_probabilities_all = MODEL_RISK.predict_proba(x_test)
    risk_class_order = list(MODEL_RISK.classes_)
    RISK_PASS_CLASS_INDEX = risk_class_order.index(1)
    risk_probabilities = risk_probabilities_all[:, RISK_PASS_CLASS_INDEX]

    risk_accuracy = accuracy_score(y_pass_test, risk_predictions)
    risk_f1 = f1_score(y_pass_test, risk_predictions, zero_division=0)
    risk_auc = roc_auc_score(y_pass_test, risk_probabilities)
    risk_cm = confusion_matrix(y_pass_test, risk_predictions)

    _print_header("MODEL 1 - RISK CLASSIFIER (XGBOOST)")
    print(f"Accuracy: {risk_accuracy:.4f}")
    print(f"F1 Score: {risk_f1:.4f}")
    print(f"AUC-ROC: {risk_auc:.4f}")
    print("Confusion Matrix:")
    print(risk_cm)

    MODEL_GRADE = XGBClassifier(
        objective="multi:softprob",
        num_class=7,
        random_state=42,
        max_depth=6,
        n_estimators=250,
        learning_rate=0.05,
        subsample=0.9,
        colsample_bytree=0.9,
        eval_metric="mlogloss",
    )
    MODEL_GRADE.fit(x_train, y_grade_train)

    grade_predictions = MODEL_GRADE.predict(x_test)
    grade_accuracy = accuracy_score(y_grade_test, grade_predictions)
    grade_macro_f1 = f1_score(y_grade_test, grade_predictions, average="macro", zero_division=0)
    per_class = f1_score(
        y_grade_test,
        grade_predictions,
        labels=list(range(7)),
        average=None,
        zero_division=0,
    )

    _print_header("MODEL 2 - GRADE CLASSIFIER (XGBOOST)")
    print(f"Accuracy: {grade_accuracy:.4f}")
    print(f"Macro F1: {grade_macro_f1:.4f}")
    print("Per-class F1:")
    for encoded_grade, score in enumerate(per_class):
        print(f"{GRADE_DECODING[encoded_grade]}: {score:.4f}")

    MODEL_AVG = XGBRegressor(
        objective="reg:squarederror",
        random_state=42,
        max_depth=6,
        n_estimators=250,
        learning_rate=0.05,
        subsample=0.9,
        colsample_bytree=0.9,
    )
    MODEL_AVG.fit(x_train, y_avg_train)

    avg_predictions = MODEL_AVG.predict(x_test)
    rmse = float(np.sqrt(mean_squared_error(y_avg_test, avg_predictions)))
    mae = mean_absolute_error(y_avg_test, avg_predictions)
    r2 = r2_score(y_avg_test, avg_predictions)

    _print_header("MODEL 3 - AVERAGE REGRESSOR (XGBOOST)")
    print(f"RMSE: {rmse:.4f}")
    print(f"MAE: {mae:.4f}")
    print(f"R2 Score: {r2:.4f}")

    _print_header("SHAP EXPLAINERS")
    EXPLAINER_RISK = shap.TreeExplainer(MODEL_RISK)
    EXPLAINER_GRADE = shap.TreeExplainer(MODEL_GRADE)
    EXPLAINER_AVG = shap.TreeExplainer(MODEL_AVG)
    print("Initialized SHAP explainers for risk, grade, and performance models.")

    joblib.dump(MODEL_RISK, MODEL_RISK_PATH)
    joblib.dump(MODEL_GRADE, MODEL_GRADE_PATH)
    joblib.dump(MODEL_AVG, MODEL_AVG_PATH)
    joblib.dump(SCALER, SCALER_PATH)

    DATASET_STATS_CACHE = {
        "shape": {"rows": int(df.shape[0]), "columns": int(df.shape[1])},
        "dtypes": {column: str(dtype) for column, dtype in df.dtypes.items()},
        "null_counts": {column: int(value) for column, value in df.isnull().sum().to_dict().items()},
        "grade_distribution": _format_distribution(grade_counts),
        "pass_fail_distribution": _format_distribution(pass_counts),
        "attendance_below_75_count": below_attendance_threshold,
        "top_correlated_with_average": {k: float(v) for k, v in correlation_top10.to_dict().items()},
        "quick_feature_importance": {k: float(v) for k, v in rf_importance.to_dict().items()},
        "feature_columns": FEATURE_COLUMNS,
    }
    with STATS_CACHE_PATH.open("w", encoding="utf-8") as f:
        json.dump(DATASET_STATS_CACHE, f)

    MODEL_READY = True
    _print_header("STARTUP COMPLETE")
    print("Models trained, explainers loaded, and artifacts saved.")


@app.on_event("startup")
def startup_event() -> None:
    _run_training_pipeline()
    _load_lms_store()


@app.get("/api/health")
def health() -> Dict[str, Any]:
    return {
        "service": "mitm-eduos-fastapi-ml",
        "version": "1.0.0",
        "status": "ok" if MODEL_READY else "initializing",
        "dataset_path": str(DATASET_PATH),
        "models_ready": MODEL_READY,
        "student_count": len(STUDENT_IDS),
    }


@app.post("/api/auth/login")
def auth_login(payload: LoginPayload) -> Dict[str, Any]:
    role = str(payload.role or "").strip().lower()
    user_id = _normalize_usn(payload.user_id)

    if role not in {"student", "teacher"}:
        raise HTTPException(status_code=422, detail="Role must be either 'student' or 'teacher'.")
    if not user_id:
        raise HTTPException(status_code=422, detail="User ID is required.")

    if role == "teacher":
        return {
            "authenticated": True,
            "role": role,
            "user_id": user_id,
            "message": "Teacher authenticated.",
        }

    if user_id in STUDENT_IDS:
        return {
            "authenticated": True,
            "role": role,
            "user_id": user_id,
            "message": "Student authenticated from dataset.",
        }

    sample = ", ".join(sorted(STUDENT_IDS)[:3]) if STUDENT_IDS else "No RollNo values loaded."
    return {
        "authenticated": False,
        "role": role,
        "user_id": user_id,
        "message": f"Student ID '{user_id}' not found in dataset RollNo. Sample IDs: {sample}",
    }


@app.get("/api/student/{roll_no}/exists")
def student_exists(roll_no: str) -> Dict[str, Any]:
    normalized_roll_no, row = _find_student_row(roll_no)
    if row is None:
        return {"exists": False}
    return {
        "exists": True,
        "roll_no": normalized_roll_no,
        "role_hint": "student",
    }


@app.get("/api/student/{roll_no}/data")
def student_data(roll_no: str) -> Dict[str, Any]:
    normalized_roll_no, row = _find_student_row(roll_no)
    if row is None:
        raise HTTPException(status_code=404, detail=f"Student '{normalized_roll_no}' not found.")
    return _student_row_to_personal_data(normalized_roll_no, row)


@app.get("/api/student/{roll_no}/predictions")
def student_predictions(roll_no: str) -> Dict[str, Any]:
    _ensure_models_ready()
    normalized_roll_no, row = _find_student_row(roll_no)
    if row is None:
        raise HTTPException(status_code=404, detail=f"Student '{normalized_roll_no}' not found.")
    return _predict_all_from_student_row(normalized_roll_no, row)


@app.get("/api/student/{roll_no}/dashboard")
def student_dashboard(roll_no: str) -> Dict[str, Any]:
    _ensure_models_ready()
    normalized_roll_no, row = _find_student_row(roll_no)
    if row is None:
        raise HTTPException(status_code=404, detail=f"Student '{normalized_roll_no}' not found.")

    personal_data = _student_row_to_personal_data(normalized_roll_no, row)
    predictions = _predict_all_from_student_row(normalized_roll_no, row)

    class_average = _to_float(DATASET_DF["Average"].mean(), 2)
    class_attendance = _to_float(DATASET_DF["Attendance"].mean(), 2)
    student_average = personal_data["average"]
    student_attendance = personal_data["attendance"]
    student_percentile = int(round(percentileofscore(DATASET_DF["Average"], student_average, kind="mean")))
    most_common_grade = str(DATASET_DF["Grade"].mode().iloc[0]) if not DATASET_DF["Grade"].mode().empty else ""

    semester_trend = [
        {"semester": "Sem 1", "marks": personal_data["sem1_marks"]},
        {"semester": "Sem 2", "marks": personal_data["sem2_marks"]},
        {"semester": "Sem 3", "marks": personal_data["sem3_marks"]},
        {"semester": "Sem 4", "marks": personal_data["sem4_marks"]},
    ]

    return {
        "roll_no": normalized_roll_no,
        "personal_data": personal_data,
        "predictions": predictions,
        "class_comparison": {
            "student_average": student_average,
            "class_average": class_average,
            "student_percentile": student_percentile,
            "attendance_vs_class": {
                "student": student_attendance,
                "class_avg": class_attendance,
            },
            "grade_vs_class": {
                "student_grade": personal_data["grade"],
                "most_common_grade": most_common_grade,
            },
        },
        "semester_trend": semester_trend,
        "alert_educator": bool(predictions.get("alert_educator", False)),
    }


@app.get("/api/teacher/dashboard")
def teacher_dashboard() -> Dict[str, Any]:
    _ensure_models_ready()
    _ensure_dataset_ready()

    grade_counts = (
        DATASET_DF["Grade"].value_counts().reindex(GRADE_DISPLAY_ORDER, fill_value=0).astype(int).to_dict()
    )
    pass_rate = float((DATASET_DF["Pass_Fail"].astype(str).str.upper() == "PASS").mean() * 100)
    avg_attendance = _to_float(DATASET_DF["Attendance"].mean(), 2)
    avg_marks = _to_float(DATASET_DF["Average"].mean(), 2)
    below_75_attendance = int((DATASET_DF["Attendance"] < 75).sum())

    stress_low = int((DATASET_DF["StressLevel"] <= 0).sum())
    stress_medium = int((DATASET_DF["StressLevel"] == 1).sum())
    stress_high = int((DATASET_DF["StressLevel"] >= 2).sum())

    risk_breakdowns = _compute_risk_breakdowns_for_dataset()
    overview_df = DATASET_DF.copy()
    overview_df["risk_level"] = [entry["overall_risk_level"] for entry in risk_breakdowns]
    overview_df["attendance_risk"] = [entry["attendance_risk"] for entry in risk_breakdowns]
    overview_df["grade_risk"] = [entry["grade_risk"] for entry in risk_breakdowns]
    overview_df["other_factors_risk"] = [entry["other_factors_risk"] for entry in risk_breakdowns]
    high_risk_df = overview_df[overview_df["risk_level"] == "High"].copy()
    high_risk_df = high_risk_df.sort_values(by=["Attendance", "Average"], ascending=[True, True])

    high_risk_students = []
    for _, row in high_risk_df.iterrows():
        high_risk_students.append(
            {
                "roll_no": str(row.get("RollNo", "")),
                "grade": str(row.get("Grade", "")),
                "attendance": _to_int(row.get("Attendance", 0)),
                "risk_level": "High",
                "attendance_risk": str(row.get("attendance_risk", "")),
                "grade_risk": str(row.get("grade_risk", "")),
                "other_factors_risk": str(row.get("other_factors_risk", "")),
                "top_risk_factor": _top_risk_factor_from_row(row),
            }
        )

    return {
        "total_students": int(len(DATASET_DF)),
        "grade_distribution": grade_counts,
        "pass_rate": round(pass_rate, 1),
        "high_risk_students": high_risk_students,
        "high_risk_count": int(len(high_risk_students)),
        "avg_attendance": avg_attendance,
        "avg_marks": avg_marks,
        "below_75_attendance": below_75_attendance,
        "stress_distribution": {
            "low": stress_low,
            "medium": stress_medium,
            "high": stress_high,
        },
    }


@app.get("/api/teacher/students")
def teacher_students(
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=20, ge=1, le=200),
    risk_filter: str = Query(default="All"),
    grade_filter: str = Query(default="All"),
) -> Dict[str, Any]:
    _ensure_models_ready()
    _ensure_dataset_ready()

    risk_filter_normalized = str(risk_filter or "All").strip().title()
    grade_filter_normalized = str(grade_filter or "All").strip().upper()

    students_df = DATASET_DF.copy()
    risk_breakdowns = _compute_risk_breakdowns_for_dataset()
    students_df["risk_level"] = [entry["overall_risk_level"] for entry in risk_breakdowns]
    students_df["attendance_risk"] = [entry["attendance_risk"] for entry in risk_breakdowns]
    students_df["grade_risk"] = [entry["grade_risk"] for entry in risk_breakdowns]
    students_df["other_factors_risk"] = [entry["other_factors_risk"] for entry in risk_breakdowns]
    students_df["roll_no"] = students_df["RollNo"].astype(str).str.upper()

    if risk_filter_normalized in {"High", "Medium", "Low"}:
        students_df = students_df[students_df["risk_level"] == risk_filter_normalized]

    if grade_filter_normalized != "ALL":
        students_df = students_df[
            students_df["Grade"].astype(str).str.upper() == grade_filter_normalized
        ]

    students_df = students_df.sort_values(by=["roll_no"], ascending=True)
    total = int(len(students_df))
    start = (page - 1) * limit
    end = start + limit
    page_df = students_df.iloc[start:end]

    students = []
    for _, row in page_df.iterrows():
        students.append(
            {
                "roll_no": str(row.get("roll_no", "")),
                "attendance": _to_int(row.get("Attendance", 0)),
                "average": _to_float(row.get("Average", 0), 2),
                "grade": str(row.get("Grade", "")),
                "risk_level": str(row.get("risk_level", "")),
                "attendance_risk": str(row.get("attendance_risk", "")),
                "grade_risk": str(row.get("grade_risk", "")),
                "other_factors_risk": str(row.get("other_factors_risk", "")),
                "pass_fail": str(row.get("Pass_Fail", "")),
            }
        )

    return {
        "total": total,
        "page": page,
        "students": students,
    }


@app.get("/api/dataset/stats")
def dataset_stats() -> Dict[str, Any]:
    _ensure_models_ready()
    return DATASET_STATS_CACHE


@app.post("/api/predict/risk")
def predict_risk(payload: RiskRequest) -> Dict[str, Any]:
    return _risk_response(payload)


@app.post("/api/predict/grade")
def predict_grade(payload: GradeRequest) -> Dict[str, Any]:
    return _grade_response(payload)


@app.post("/api/predict/performance")
def predict_performance(payload: PerformanceRequest) -> Dict[str, Any]:
    return _performance_response(payload)


@app.post("/api/predict/all")
def predict_all(payload: PredictAllRequest) -> Dict[str, Any]:
    return _predict_all(payload)


@app.post("/api/alerts/check")
def check_alerts(payload: Any) -> Dict[str, Any]:
    _ensure_models_ready()
    student_payloads: List[Dict[str, Any]] = []
    if isinstance(payload, list):
        student_payloads = payload
    elif isinstance(payload, dict) and isinstance(payload.get("students"), list):
        student_payloads = payload["students"]
    else:
        raise HTTPException(
            status_code=422,
            detail="Payload must be a list of students or an object with a 'students' array.",
        )

    alerts: List[Dict[str, Any]] = []
    valid_students: List[RiskRequest] = []
    for student in student_payloads:
        valid_students.append(RiskRequest(**student))

    for student in valid_students:
        risk = _risk_response(student)
        if risk["alert_educator"]:
            alerts.append(
                {
                    "student_id": risk["student_id"],
                    "risk_level": risk["risk_level"],
                    "pass_probability": risk["pass_probability"],
                    "top_risk_factors": risk["top_risk_factors"],
                }
            )

    return {
        "total_students": len(valid_students),
        "alerts_count": len(alerts),
        "alerts": alerts,
    }


@app.get("/api/dashboard/trends")
def dashboard_trends() -> Dict[str, Any]:
    return _dashboard_trends()


@app.post("/api/lms/sync")
def lms_sync(payload: Dict[str, Any]) -> Dict[str, Any]:
    global LMS_STORE
    if not isinstance(payload, dict):
        raise HTTPException(status_code=422, detail="Payload must be a JSON object.")

    LMS_STORE = _coerce_lms_store(payload)
    _save_lms_store()

    return {
        "status": "synced",
        "synced_count": sum(len(LMS_STORE[key]) for key in ["notes", "attendance", "marks", "syllabus"]),
        "notes_count": len(LMS_STORE["notes"]),
        "attendance_count": len(LMS_STORE["attendance"]),
        "marks_count": len(LMS_STORE["marks"]),
        "syllabus_count": len(LMS_STORE["syllabus"]),
        "message": "LMS data persisted successfully.",
    }


@app.get("/api/lms/data")
def lms_data() -> Dict[str, Any]:
    return {
        "notes": LMS_STORE["notes"],
        "attendance": LMS_STORE["attendance"],
        "marks": LMS_STORE["marks"],
        "syllabus": LMS_STORE["syllabus"],
    }


if __name__ == "__main__":
    port = int(os.getenv("ML_API_PORT", "8001"))
    uvicorn.run("main:app", host="0.0.0.0", port=port, reload=False)
