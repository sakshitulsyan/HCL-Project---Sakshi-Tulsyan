# ER & Star Schema Architecture

## 1. Star Schema Diagram

```mermaid
erDiagram
    DIM_PROGRAM ||--o{ DIM_STUDENT : "enrolls"
    DIM_STUDENT ||--o{ FACT_STUDENT_PERFORMANCE : "achieves"

    DIM_PROGRAM {
        NUMBER PROGRAM_ID PK
        VARCHAR2 PROGRAM_NAME
        VARCHAR2 ADVISOR_NAME
    }

    DIM_STUDENT {
        VARCHAR2 STUDENT_ID PK
        VARCHAR2 STUDENT_NAME
        VARCHAR2 GENDER
        NUMBER PROGRAM_ID FK
        CHAR SECTION
    }

    FACT_STUDENT_PERFORMANCE {
        NUMBER PERF_ID PK
        VARCHAR2 STUDENT_ID FK
        VARCHAR2 SEMESTER
        NUMBER MATH_MARKS
        NUMBER CORE1_MARKS
        NUMBER CORE2_MARKS
        NUMBER CORE3_MARKS
        NUMBER COMM_MARKS
        NUMBER ABSENT_SUBJECTS
        NUMBER MIN_SUBJECT_MARK
        NUMBER TOTAL_MARKS
        NUMBER PERCENTAGE
        VARCHAR2 ACADEMIC_GRADE
        NUMBER STANDARD_RANK
        NUMBER DENSE_RANK
        NUMBER CLASSES_CONDUCTED
        NUMBER CLASSES_ATTENDED
        NUMBER ATTENDANCE_PCT
        VARCHAR2 ATTENDANCE_STATUS
        VARCHAR2 FINAL_RESULT
    }
```

## 2. Excel Workbook Data Model Mapping

In the Excel workbook (`output/Student_Performance_Attendance_Dashboard.xlsx`), the relational/star model is materialized for zero-macro self-service analytics:

1. **`Student_Master` (`tblStudents`)**: Denormalized analytical grain (1 row per `Student_ID` + `Semester`, 120 rows) holding raw marks, attendance counts, and live Excel formulas for grades, ranks, ties, and final eligibility.
2. **`Analytics_Engine`**: Aggregation & filter engine connected to `Dashboard!C4` (Program), `Dashboard!F4` (Section), and `Dashboard!I4` (Attendance Threshold).
3. **`Low_Attendance_List` (`tblLowAttendance`)**: Operational exception table filtered to `< 75%` attendance with shortfall class calculation and risk tiering.
4. **`Toppers_And_Rankings`**: Cohort & program-wise merit leaderboard with `Standard_Rank` and `Dense_Rank`.
5. **`HandCheck_20_Students` (`tblHandCheck`)**: Automated vs manual reconciliation table verifying 20 representative & edge-case students.
6. **`Dashboard`**: Executive presentation layer with KPI cards, 4 live-linked charts, Top 10 leaderboard, and urgent attendance alerts.
