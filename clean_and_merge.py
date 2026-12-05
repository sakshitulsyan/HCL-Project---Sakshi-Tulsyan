"""
Student Performance and Attendance Data Cleaning & Merge Pipeline
Project 12: Student Performance and Attendance Dashboard

Reads raw_student_marks.csv and raw_attendance.csv, resolves data quality
anomalies (duplicates, whitespace, inconsistent casing, mixed date formats,
and non-standard absent tokens), merges marks and attendance, applies grading
and eligibility rules, and exports cleaned_student_performance.csv.
"""

from pathlib import Path
import pandas as pd
import numpy as np

ATTENDANCE_THRESHOLD = 0.75
SUBJECT_COLS = ["Math_Marks", "Core1_Marks", "Core2_Marks", "Core3_Marks", "Comm_Marks"]

PROGRAM_CANONICAL = {
    "b.tech cse": "B.Tech CSE",
    "b.tech ai&ds": "B.Tech AI&DS",
    "b.tech ece": "B.Tech ECE",
    "b.tech me": "B.Tech ME",
}


def normalize_mark(val):
    """Normalize numeric marks and standardize absent tokens to 'AB'."""
    if pd.isna(val):
        return "AB"
    s = str(val).strip()
    if s == "" or s.lower() in {"ab", "absent", "na", "n/a", "null"}:
        return "AB"
    num = float(s)
    if num < 0 or num > 100:
        raise ValueError(f"Mark out of valid range [0, 100]: {num}")
    return int(round(num))


def compute_grade(row: pd.Series) -> str:
    """Compute academic grade handling absent marks and subject-level fails."""
    if row["Absent_Subjects"] > 0:
        return "F (AB)"
    if row["Min_Subject_Mark"] < 40:
        return "F"
    pct = row["Percentage"]
    if pct >= 90.0:
        return "A+"
    if pct >= 80.0:
        return "A"
    if pct >= 70.0:
        return "B+"
    if pct >= 60.0:
        return "B"
    if pct >= 50.0:
        return "C"
    if pct >= 40.0:
        return "D"
    return "F"


def compute_final_result(row: pd.Series, threshold: float = ATTENDANCE_THRESHOLD) -> str:
    """Combine marks, absence, and attendance eligibility into final status."""
    if row["Absent_Subjects"] > 0:
        return "Fail (Absent)"
    if row["Min_Subject_Mark"] < 40 or row["Percentage"] < 40.0:
        return "Fail (Marks)"
    if (row["Attendance_Pct"] / 100.0) < threshold:
        return "Detained (Low Att.)"
    return "Pass"


def main():
    base_dir = Path(__file__).resolve().parent.parent
    raw_marks_path = base_dir / "data" / "raw_student_marks.csv"
    raw_att_path = base_dir / "data" / "raw_attendance.csv"
    out_path = base_dir / "data" / "cleaned_student_performance.csv"

    marks_df = pd.read_csv(raw_marks_path, dtype=str)
    att_df = pd.read_csv(raw_att_path, dtype=str)

    # 1. Trim whitespace & standardize text
    for col in ["Student_ID", "Student_Name", "Gender", "Program", "Section", "Semester"]:
        marks_df[col] = marks_df[col].str.strip()
    marks_df["Program"] = (
        marks_df["Program"].str.lower().map(PROGRAM_CANONICAL).fillna(marks_df["Program"])
    )
    marks_df["Exam_Date"] = pd.to_datetime(marks_df["Exam_Date"], format="mixed", dayfirst=True).dt.strftime("%Y-%m-%d")

    for col in ["Student_ID", "Semester", "Advisor"]:
        att_df[col] = att_df[col].str.strip()
    att_df["As_Of_Date"] = pd.to_datetime(att_df["As_Of_Date"], format="mixed", dayfirst=True).dt.strftime("%Y-%m-%d")
    att_df["Classes_Conducted"] = att_df["Classes_Conducted"].astype(int)
    att_df["Classes_Attended"] = att_df["Classes_Attended"].astype(int)

    # 2. Deduplicate on business key (Student_ID, Semester)
    marks_df = marks_df.drop_duplicates(subset=["Student_ID", "Semester"], keep="first").copy()
    att_df = att_df.drop_duplicates(subset=["Student_ID", "Semester"], keep="first").copy()

    # 3. Normalize marks & absent tokens
    for col in SUBJECT_COLS:
        marks_df[col] = marks_df[col].apply(normalize_mark)

    # 4. Merge marks and attendance
    merged = pd.merge(
        marks_df,
        att_df[["Student_ID", "Semester", "Classes_Conducted", "Classes_Attended"]],
        on=["Student_ID", "Semester"],
        how="inner",
        validate="one_to_one",
    )

    # 5. Derived performance metrics
    numeric_marks = merged[SUBJECT_COLS].replace("AB", np.nan).astype(float)
    merged["Absent_Subjects"] = (merged[SUBJECT_COLS] == "AB").sum(axis=1)
    merged["Min_Subject_Mark"] = np.where(
        merged["Absent_Subjects"] > 0, 0, numeric_marks.min(axis=1).astype(int)
    )
    merged["Total_Marks"] = numeric_marks.fillna(0).sum(axis=1).astype(int)
    merged["Percentage"] = (merged["Total_Marks"] / 500.0 * 100.0).round(1)
    merged["Academic_Grade"] = merged.apply(compute_grade, axis=1)

    # Tie-aware rankings
    merged["Standard_Rank"] = merged["Total_Marks"].rank(method="min", ascending=False).astype(int)
    merged["Dense_Rank"] = merged["Total_Marks"].rank(method="dense", ascending=False).astype(int)
    tie_counts = merged["Total_Marks"].map(merged["Total_Marks"].value_counts())
    merged["Tie_Flag"] = np.where(tie_counts > 1, "Tie (" + tie_counts.astype(str) + ")", "Unique")

    # Attendance metrics
    merged["Attendance_Pct"] = (merged["Classes_Attended"] / merged["Classes_Conducted"] * 100.0).round(1)
    merged["Attendance_Status"] = np.where(
        (merged["Classes_Attended"] / merged["Classes_Conducted"]) >= ATTENDANCE_THRESHOLD,
        "Eligible",
        "Low Attendance",
    )
    merged["Final_Result"] = merged.apply(compute_final_result, axis=1)

    merged.to_csv(out_path, index=False)
    print(f"Exported {len(merged)} cleaned records to {out_path}")


if __name__ == "__main__":
    main()
