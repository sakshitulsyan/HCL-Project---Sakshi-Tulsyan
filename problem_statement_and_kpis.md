# Problem Statement and KPI Definitions

## 1. Business Problem Statement
Academic coordinators, department heads, and faculty advisors lack a unified view connecting **student examination marks** with **classroom attendance eligibility**. Currently, marks and attendance sit in separate raw logs with inconsistent formatting, unstandardized absent tokens, and manual rank/grade calculations—making it slow to identify at-risk students before end-of-semester detention, verify borderline grades, or recognize department toppers fairly when ties occur.

This project delivers an **interactive Excel Student Performance & Attendance Dashboard** (backed by reproducible data cleaning scripts, Oracle SQL/PL-SQL grading procedures, and a 20-student hand-check verification suite) to provide real-time visibility into pass rates, attendance compliance, subject performance, and merit rankings.

---

## 2. KPI Definitions & Business Rules

| KPI / Metric | Formula / Calculation | Business Rule / Threshold |
| :--- | :--- | :--- |
| **Total Students** | `COUNT(Student_ID)` | Distinct students in the active cohort (120 total across 4 programs) |
| **Absent Subjects** | `COUNTIF(Math:Comm, "AB")` | Counts subjects marked `"AB"` (Absent) per student |
| **Min Subject Mark** | `IF(Absent>0, 0, MIN(Math:Comm))` | Lowest mark across 5 subjects; `0` if absent in any subject |
| **Total Marks** | `SUM(Math:Comm)` | Sum out of 500; Excel `SUM()` safely ignores `"AB"` text |
| **Percentage (%)** | `Total_Marks / 500` | Overall academic percentage (`0.0% – 100.0%`) |
| **Academic Grade** | Tiered conditional logic | `F (AB)` if any `AB`; `F` if any subject `< 40`; else `A+ >=90%`, `A >=80%`, `B+ >=70%`, `B >=60%`, `C >=50%`, `D >=40%` |
| **Attendance %** | `Classes_Attended / Classes_Conducted` | Ratio of attended sessions to 120 conducted sessions |
| **Attendance Status** | `Attendance_Pct >= Threshold` | `Eligible` if `>= 75.0%` (configurable on `Dashboard!I4`), else `Low Attendance` |
| **Final Result** | Combined Marks + Absence + Attendance | `Fail (Absent)` -> `Fail (Marks)` -> `Detained (Low Att.)` -> `Pass` |
| **Overall Pass Rate (%)** | `Pass_Count / Total_Students` | Share of cohort achieving `Pass` (both academically & attendance-eligible) |
| **Standard Rank** | `RANK(Total_Marks, Range, 0)` | Competition ranking where ties share identical rank (e.g., `1, 2, 2, 4`) |
| **Shortfall Classes** | `MAX(0, ROUNDUP(Threshold * Conducted - Attended, 0))` | Additional classes needed for a low-attendance student to reach 75% |
