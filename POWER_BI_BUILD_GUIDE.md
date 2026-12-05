# Power BI Build Guide (`.pbix` Blueprint)

> **Note:** Power BI Desktop is not installed on this machine, so an executable local web dashboard (`server.js` at `http://127.0.0.1:3000`) and interactive Excel Dashboard (`output/Student_Performance_Attendance_Dashboard.xlsx`) are provided and runnable out of the box. If you open Power BI Desktop on a Windows workstation with Power BI installed, follow these steps to assemble the `.pbix`:

1. **Get Data**: Load `data/cleaned_student_performance.csv` (or run `powerbi/power_query_m.pq` against the raw CSVs, or connect directly to `Oracle` using `sql/04_analytical_queries_and_views.sql`).
2. **Add What-If Parameter**: Create `Attendance Threshold` parameter (`0.60` to `0.90`, step `0.01`, default `0.75`).
3. **Add DAX Measures**: Copy the measures from `powerbi/dax_measures.dax` (`Total Students`, `Overall Pass Rate %`, `Average Marks %`, `Average Attendance %`, `Low Attendance Students`, `Absent Student Cases`, `Dynamic Standard Rank`, `Dynamic Dense Rank`).
4. **Build 4 Report Pages**:
   - **Page 1 — Executive Overview**: 6 KPI Cards, Program/Section/Grade/Status Slicers, Grade Distribution Bar Chart, Subject-wise Avg Marks Bar Chart, Program Comparison Clustered Column Chart, Attendance vs Marks Scatter Plot.
   - **Page 2 — Toppers & Rankings**: Tie-aware Toppers Matrix (`Dynamic Standard Rank`, `Dynamic Dense Rank`) + Drill-through to Student Scorecard.
   - **Page 3 — Low Attendance Alerts**: Table filtered to `Attendance_Pct < Threshold` with `Shortfall Classes Needed` and conditional formatting.
   - **Page 4 — Data Quality & 20-Student Hand-Check**: Reconciliation cards and 20-student verification table.
