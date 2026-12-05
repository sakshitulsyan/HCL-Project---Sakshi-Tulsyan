# Student Performance and Attendance Dashboard (Project 12)

A complete end-to-end **HR & Education Analytics Project** featuring:
1. **Live Interactive Local Dashboard** (`server.js` + `public/index.html` backed by local SQLite `data/student_performance.db`) at `http://127.0.0.1:3000`
2. **Interactive Excel Workbook** (`output/Student_Performance_Attendance_Dashboard.xlsx`) with 7 tabs, live formulas, conditional formatting, and 4 native charts
3. **Python Cleaning Pipeline & Jupyter Notebook** (`scripts/clean_and_merge.py` & `notebooks/student_performance_analysis.ipynb`)
4. **Oracle SQL & PL/SQL Package** (`sql/01_ddl_tables.sql` through `04_analytical_queries_and_views.sql`)
5. **Power BI Blueprint, DAX Measures & Power Query M** (`powerbi/`)
6. **Full Project Documentation** (`docs/`)

---

## Quick Start (Run Locally)

```powershell
# 1. Build datasets, local SQLite DB, and Excel Dashboard
node scripts/generate_datasets.js
node scripts/run_sql_pipeline.js
node scripts/build_excel_dashboard.js

# 2. Verify all metrics & 20-student hand-check
node scripts/verify_project.js

# 3. Start the interactive local dashboard server
node server.js
# Open http://127.0.0.1:3000 in your browser
```

---

## Repository Structure

```text
student-performance-attendance-dashboard/
├── server.js                                           # Local HTTP + SQLite API server (port 3000)
├── public/
│   └── index.html                                      # Interactive BI dashboard UI (slicers, SVG charts, drill-down)
├── output/
│   └── Student_Performance_Attendance_Dashboard.xlsx   # 7-tab interactive Excel dashboard workbook
├── data/
│   ├── raw_student_marks.csv                           # Raw marks (with deliberate anomalies)
│   ├── raw_attendance.csv                              # Raw attendance (with duplicates & mixed dates)
│   ├── cleaned_student_performance.csv                 # Reconciled 120-row cleaned dataset
│   ├── student_performance.db                          # Local SQLite database with star schema & views
│   └── dataset_summary.json                            # Deterministic verification summary
├── scripts/
│   ├── generate_datasets.js                            # Deterministic raw & clean dataset generator
│   ├── run_sql_pipeline.js                             # Local SQLite ETL, window ranking & verification
│   ├── build_excel_dashboard.js                        # OpenXML Excel dashboard builder
│   ├── verify_project.js                               # End-to-end KPI & hand-check verification script
│   └── clean_and_merge.py                              # Python (pandas) cleaning & merge pipeline
├── notebooks/
│   └── student_performance_analysis.ipynb              # Jupyter EDA & edge-case verification notebook
├── sql/
│   ├── 01_ddl_tables.sql                               # Oracle Star Schema & staging DDL
│   ├── 02_load_and_merge.sql                           # Staging deduplication & MERGE load
│   ├── 03_plsql_grade_procedure.sql                    # PL/SQL grading & ranking stored procedure
│   └── 04_analytical_queries_and_views.sql             # Analytical views & 20-student verification query
├── powerbi/
│   ├── POWER_BI_BUILD_GUIDE.md                         # Step-by-step .pbix build guide
│   ├── dax_measures.dax                                # Complete DAX measures library
│   └── power_query_m.pq                                # Power Query M cleaning & merge script
└── docs/
    ├── problem_statement_and_kpis.md                   # Problem statement & KPI definitions
    ├── er_star_schema.md                               # Mermaid ER/Star schema & workbook mapping
    ├── data_quality_report.md                          # Raw vs clean reconciliation & edge-case tests
    └── insights_summary.md                             # Executive findings & recommendations
```

---

## Edge Cases & Acceptance Criteria Verification

| Requirement | Implementation & Result |
| :--- | :--- |
| **Absent Marks (`AB`)** | `COUNTIF`/`CASE` + `SUM()` safely ignores `"AB"`; assigns `F (AB)` and `Fail (Absent)` with zero formula errors |
| **Attendance Below Threshold (`< 75%`)** | 31 flagged students surfaced in `Low Attendance List`; `STU-1036` at exact `75.0%` verified as `Eligible` |
| **Tie in Rank** | `RANK()` / `DENSE_RANK()` verified on tied Rank 2 (`468/500`), Rank 4 (`466/500`), Rank 6 (`445/500`), and Rank 15 (`420/500`) |
| **Hand-Check 20 Students** | **20 / 20 MATCH** across Total, %, Attendance %, Grade, Rank, and Final Result in both SQL and Excel |
