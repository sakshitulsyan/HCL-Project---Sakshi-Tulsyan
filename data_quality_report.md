# Data Quality & Reconciliation Report

## 1. Source Reconciliation Summary

| Dataset / Stage | Row Count | Notes |
| :--- | :---: | :--- |
| `data/raw_student_marks.csv` | 122 | Includes 2 duplicate rows and unstandardized tokens |
| `data/raw_attendance.csv` | 123 | Includes 3 duplicate rows and mixed date formats |
| `data/cleaned_student_performance.csv` | **120** | 1:1 inner join on `(Student_ID, Semester)` after deduplication |
| `Student_Master` in Excel | **120** | Exact row-count match with cleaned dataset (`0` orphan rows) |

---

## 2. Anomalies Detected & Remediated

| # | Anomaly Type | Raw Observation | Remediation Applied | Scope |
| :---: | :--- | :--- | :--- | :---: |
| 1 | **Duplicate Records** | Duplicate student rows in marks (2) and attendance (3) logs | Deduplicated on `(Student_ID, Semester)` keeping first valid record | 5 rows removed |
| 2 | **Whitespace & Casing** | `" b.tech cse "`, `"B.Tech ai&ds"`, padded student names | Trimmed leading/trailing whitespace and mapped canonical program names | 3 records fixed |
| 3 | **Unstandardized Absent Tokens** | Mix of `"absent"`, `"ab"`, `"Absent"`, `"AB"`, and blank `""` | Normalized all non-numeric/missing exam marks to `"AB"` (or `NULL` in Oracle) | 9 cells / 5 students |
| 4 | **Mixed Date Formats** | `DD/MM/YYYY`, `DD-Mon-YYYY`, and `YYYY-MM-DD` in same column | Standardized all dates to ISO `YYYY-MM-DD` | 4 records fixed |

---

## 3. Mandatory Edge-Case Test Results

| Test Case | Test Scenario & Sample IDs | Expected Behavior | Verified Outcome |
| :--- | :--- | :--- | :--- |
| **Absent Marks** | `STU-1006` (1 AB), `STU-1053` (2 AB), `STU-1105` (All 5 AB) | No `#VALUE!` errors; `SUM()` treats `AB` as `0`; `Academic_Grade = "F (AB)"`; `Final_Result = "Fail (Absent)"` | **PASS** (All 5 absent students handled cleanly) |
| **Attendance Below Threshold** | `STU-1009` (87.0% marks, 73.3% att), `STU-1019` (74.2% att), `STU-1065` (58.3% att), `STU-1036` (exact 75.0% boundary) | `< 75.0%` flagged `Low Attendance` / `Detained (Low Att.)` unless failed marks/AB; exact `75.0%` is `Eligible` | **PASS** (31 low-attendance students listed; `STU-1036` at `75.0%` passed) |
| **Tie in Rank** | Rank 2 tie (`STU-1016`, `STU-1031` @ 468/500); Rank 4 tie (`STU-1007`, `STU-1027` @ 466/500) | `RANK()` assigns identical rank to ties and skips subsequent rank (`1, 2, 2, 4, 4, 6`); `Tie_Flag` surfaces ties | **PASS** (All ties flagged and ranked accurately) |
| **20-Student Hand-Check** | Sheet `HandCheck_20_Students` comparing Excel formulas vs manual calculation | 20/20 exact match on Total, %, Attendance %, Grade, Rank, and Final Result | **PASS (20/20 MATCH)** |
