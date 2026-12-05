const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const rootDir = path.join(__dirname, '..');
const dataDir = path.join(rootDir, 'data');
const dbPath = path.join(dataDir, 'student_performance.db');

function parseCsv(filePath) {
  const lines = fs.readFileSync(filePath, 'utf8').trim().split(/\r?\n/);
  const headers = lines[0].split(',').map(h => h.trim());
  return lines.slice(1).map(line => {
    const vals = line.split(',');
    const obj = {};
    headers.forEach((h, i) => { obj[h] = vals[i] !== undefined ? vals[i] : ''; });
    return obj;
  });
}

function normalizeProgram(raw) {
  const key = raw.trim().toLowerCase();
  const map = {
    'b.tech cse': 'B.Tech CSE',
    'b.tech ai&ds': 'B.Tech AI&DS',
    'b.tech ece': 'B.Tech ECE',
    'b.tech me': 'B.Tech ME'
  };
  return map[key] || raw.trim();
}

function normalizeMark(raw) {
  const s = String(raw || '').trim();
  if (!s || ['ab', 'absent', 'na', 'null'].includes(s.toLowerCase())) return null;
  const n = Number(s);
  if (Number.isNaN(n) || n < 0 || n > 100) throw new Error(`Invalid mark: ${s}`);
  return Math.round(n);
}

function runPipeline(attThreshold = 75.0) {
  if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
  const db = new DatabaseSync(dbPath);

  db.exec(`
    CREATE TABLE DIM_PROGRAM (
      PROGRAM_ID INTEGER PRIMARY KEY AUTOINCREMENT,
      PROGRAM_NAME TEXT NOT NULL UNIQUE,
      ADVISOR_NAME TEXT NOT NULL
    );

    CREATE TABLE DIM_STUDENT (
      STUDENT_ID TEXT PRIMARY KEY,
      STUDENT_NAME TEXT NOT NULL,
      GENDER TEXT NOT NULL,
      PROGRAM_ID INTEGER NOT NULL REFERENCES DIM_PROGRAM(PROGRAM_ID),
      SECTION TEXT NOT NULL CHECK (SECTION IN ('A', 'B'))
    );

    CREATE TABLE FACT_STUDENT_PERFORMANCE (
      PERF_ID INTEGER PRIMARY KEY AUTOINCREMENT,
      STUDENT_ID TEXT NOT NULL REFERENCES DIM_STUDENT(STUDENT_ID),
      SEMESTER TEXT NOT NULL,
      MATH_MARKS INTEGER,
      CORE1_MARKS INTEGER,
      CORE2_MARKS INTEGER,
      CORE3_MARKS INTEGER,
      COMM_MARKS INTEGER,
      ABSENT_SUBJECTS INTEGER DEFAULT 0,
      MIN_SUBJECT_MARK INTEGER DEFAULT 0,
      TOTAL_MARKS INTEGER DEFAULT 0,
      PERCENTAGE REAL DEFAULT 0,
      ACADEMIC_GRADE TEXT,
      STANDARD_RANK INTEGER,
      DENSE_RANK INTEGER,
      TIE_FLAG TEXT,
      CLASSES_CONDUCTED INTEGER NOT NULL,
      CLASSES_ATTENDED INTEGER NOT NULL,
      ATTENDANCE_PCT REAL,
      ATTENDANCE_STATUS TEXT,
      FINAL_RESULT TEXT,
      UNIQUE (STUDENT_ID, SEMESTER)
    );
  `);

  const rawMarks = parseCsv(path.join(dataDir, 'raw_student_marks.csv'));
  const rawAtt = parseCsv(path.join(dataDir, 'raw_attendance.csv'));

  // Deduplicate on (Student_ID, Semester)
  const marksMap = new Map();
  for (const r of rawMarks) {
    const key = `${r.Student_ID.trim()}|${r.Semester.trim()}`;
    if (!marksMap.has(key)) marksMap.set(key, r);
  }
  const attMap = new Map();
  for (const r of rawAtt) {
    const key = `${r.Student_ID.trim()}|${r.Semester.trim()}`;
    if (!attMap.has(key)) attMap.set(key, r);
  }

  const insProg = db.prepare('INSERT OR IGNORE INTO DIM_PROGRAM (PROGRAM_NAME, ADVISOR_NAME) VALUES (?, ?)');
  const getProg = db.prepare('SELECT PROGRAM_ID FROM DIM_PROGRAM WHERE PROGRAM_NAME = ?');
  const insStu = db.prepare('INSERT OR IGNORE INTO DIM_STUDENT (STUDENT_ID, STUDENT_NAME, GENDER, PROGRAM_ID, SECTION) VALUES (?, ?, ?, ?, ?)');
  const insFact = db.prepare(`
    INSERT INTO FACT_STUDENT_PERFORMANCE (
      STUDENT_ID, SEMESTER, MATH_MARKS, CORE1_MARKS, CORE2_MARKS, CORE3_MARKS, COMM_MARKS,
      ABSENT_SUBJECTS, MIN_SUBJECT_MARK, TOTAL_MARKS, PERCENTAGE, ACADEMIC_GRADE,
      CLASSES_CONDUCTED, CLASSES_ATTENDED, ATTENDANCE_PCT, ATTENDANCE_STATUS, FINAL_RESULT
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const [key, m] of marksMap.entries()) {
    const a = attMap.get(key);
    if (!a) continue;

    const stuId = m.Student_ID.trim();
    const stuName = m.Student_Name.trim();
    const gender = m.Gender.trim();
    const prog = normalizeProgram(m.Program);
    const sec = m.Section.trim();
    const sem = m.Semester.trim();
    const advisor = a.Advisor.trim();

    insProg.run(prog, advisor);
    const progRow = getProg.get(prog);
    insStu.run(stuId, stuName, gender, progRow.PROGRAM_ID, sec);

    const marks = [
      normalizeMark(m.Math_Marks),
      normalizeMark(m.Core1_Marks),
      normalizeMark(m.Core2_Marks),
      normalizeMark(m.Core3_Marks),
      normalizeMark(m.Comm_Marks)
    ];

    const absentCnt = marks.filter(v => v === null).length;
    const minMark = absentCnt > 0 ? 0 : Math.min(...marks);
    const total = marks.reduce((acc, v) => acc + (v === null ? 0 : v), 0);
    const pct = Number(((total / 500) * 100).toFixed(2));

    let grade = 'F';
    if (absentCnt > 0) grade = 'F (AB)';
    else if (minMark < 40) grade = 'F';
    else if (pct >= 90) grade = 'A+';
    else if (pct >= 80) grade = 'A';
    else if (pct >= 70) grade = 'B+';
    else if (pct >= 60) grade = 'B';
    else if (pct >= 50) grade = 'C';
    else if (pct >= 40) grade = 'D';

    const conducted = Number(a.Classes_Conducted);
    const attended = Number(a.Classes_Attended);
    const attPct = Number(((attended / conducted) * 100).toFixed(2));
    const attStatus = attPct >= attThreshold ? 'Eligible' : 'Low Attendance';

    let finalResult = 'Pass';
    if (absentCnt > 0) finalResult = 'Fail (Absent)';
    else if (minMark < 40 || pct < 40) finalResult = 'Fail (Marks)';
    else if (attPct < attThreshold) finalResult = 'Detained (Low Att.)';

    insFact.run(
      stuId, sem, marks[0], marks[1], marks[2], marks[3], marks[4],
      absentCnt, minMark, total, pct, grade,
      conducted, attended, attPct, attStatus, finalResult
    );
  }

  // Compute SQL Window Function Ranks (RANK, DENSE_RANK, Tie count)
  db.exec(`
    WITH RANKED AS (
      SELECT
        PERF_ID,
        RANK() OVER (PARTITION BY SEMESTER ORDER BY TOTAL_MARKS DESC) AS STD_RNK,
        DENSE_RANK() OVER (PARTITION BY SEMESTER ORDER BY TOTAL_MARKS DESC) AS DNS_RNK,
        COUNT(*) OVER (PARTITION BY SEMESTER, TOTAL_MARKS) AS TIE_CNT
      FROM FACT_STUDENT_PERFORMANCE
    )
    UPDATE FACT_STUDENT_PERFORMANCE
    SET
      STANDARD_RANK = (SELECT STD_RNK FROM RANKED WHERE RANKED.PERF_ID = FACT_STUDENT_PERFORMANCE.PERF_ID),
      DENSE_RANK    = (SELECT DNS_RNK FROM RANKED WHERE RANKED.PERF_ID = FACT_STUDENT_PERFORMANCE.PERF_ID),
      TIE_FLAG      = CASE
                        WHEN (SELECT TIE_CNT FROM RANKED WHERE RANKED.PERF_ID = FACT_STUDENT_PERFORMANCE.PERF_ID) > 1
                        THEN 'Tie (' || (SELECT TIE_CNT FROM RANKED WHERE RANKED.PERF_ID = FACT_STUDENT_PERFORMANCE.PERF_ID) || ')'
                        ELSE 'Unique'
                      END;

    CREATE VIEW VW_CLASS_PASS_RATE AS
    SELECT
      p.PROGRAM_NAME,
      s.SECTION,
      COUNT(*) AS TOTAL_STUDENTS,
      SUM(CASE WHEN f.FINAL_RESULT = 'Pass' THEN 1 ELSE 0 END) AS PASSED_COUNT,
      ROUND(100.0 * AVG(CASE WHEN f.FINAL_RESULT = 'Pass' THEN 1.0 ELSE 0.0 END), 2) AS PASS_RATE_PCT,
      ROUND(AVG(f.PERCENTAGE), 2) AS AVG_MARKS_PCT,
      ROUND(AVG(f.ATTENDANCE_PCT), 2) AS AVG_ATTENDANCE_PCT,
      SUM(CASE WHEN f.ATTENDANCE_STATUS = 'Low Attendance' THEN 1 ELSE 0 END) AS LOW_ATT_COUNT
    FROM FACT_STUDENT_PERFORMANCE f
    JOIN DIM_STUDENT s ON f.STUDENT_ID = s.STUDENT_ID
    JOIN DIM_PROGRAM p ON s.PROGRAM_ID = p.PROGRAM_ID
    GROUP BY p.PROGRAM_NAME, s.SECTION;

    CREATE VIEW VW_LOW_ATTENDANCE_LIST AS
    SELECT
      s.STUDENT_ID, s.STUDENT_NAME, p.PROGRAM_NAME, s.SECTION,
      f.PERCENTAGE AS MARKS_PCT, f.CLASSES_CONDUCTED, f.CLASSES_ATTENDED, f.ATTENDANCE_PCT,
      CAST(MAX(0, CEIL(0.75 * f.CLASSES_CONDUCTED - f.CLASSES_ATTENDED)) AS INTEGER) AS SHORTFALL_CLASSES,
      CASE
        WHEN f.ATTENDANCE_PCT < 60 THEN 'Critical (<60%)'
        WHEN f.ATTENDANCE_PCT < 70 THEN 'High (60-69%)'
        ELSE 'Borderline (70-74.9%)'
      END AS RISK_TIER
    FROM FACT_STUDENT_PERFORMANCE f
    JOIN DIM_STUDENT s ON f.STUDENT_ID = s.STUDENT_ID
    JOIN DIM_PROGRAM p ON s.PROGRAM_ID = p.PROGRAM_ID
    WHERE f.ATTENDANCE_PCT < 75.0
    ORDER BY f.ATTENDANCE_PCT ASC, f.TOTAL_MARKS DESC;

    CREATE VIEW VW_TOPPERS_LEADERBOARD AS
    SELECT
      f.STANDARD_RANK, f.DENSE_RANK, s.STUDENT_ID, s.STUDENT_NAME,
      p.PROGRAM_NAME, s.SECTION, f.TOTAL_MARKS, f.PERCENTAGE,
      f.ACADEMIC_GRADE, f.ATTENDANCE_PCT, f.TIE_FLAG, f.FINAL_RESULT
    FROM FACT_STUDENT_PERFORMANCE f
    JOIN DIM_STUDENT s ON f.STUDENT_ID = s.STUDENT_ID
    JOIN DIM_PROGRAM p ON s.PROGRAM_ID = p.PROGRAM_ID
    ORDER BY f.STANDARD_RANK ASC, f.ATTENDANCE_PCT DESC;
  `);

  const total = db.prepare('SELECT COUNT(*) AS cnt FROM FACT_STUDENT_PERFORMANCE').get().cnt;
  const lowAtt = db.prepare('SELECT COUNT(*) AS cnt FROM VW_LOW_ATTENDANCE_LIST').get().cnt;
  const passRate = db.prepare("SELECT ROUND(100.0 * AVG(CASE WHEN FINAL_RESULT='Pass' THEN 1.0 ELSE 0.0 END), 2) AS r FROM FACT_STUDENT_PERFORMANCE").get().r;

  // Cross-verify against dataset_summary.json
  const summary = JSON.parse(fs.readFileSync(path.join(dataDir, 'dataset_summary.json'), 'utf8'));
  const dbRows = db.prepare(`
    SELECT s.STUDENT_ID, p.PROGRAM_NAME, f.TOTAL_MARKS, f.ACADEMIC_GRADE, f.STANDARD_RANK, f.FINAL_RESULT
    FROM FACT_STUDENT_PERFORMANCE f
    JOIN DIM_STUDENT s ON f.STUDENT_ID = s.STUDENT_ID
    JOIN DIM_PROGRAM p ON s.PROGRAM_ID = p.PROGRAM_ID
  `).all();

  let mismatches = 0;
  for (const r of dbRows) {
    const exp = summary.students.find(x => x.studentId === r.STUDENT_ID);
    if (!exp || exp.program !== r.PROGRAM_NAME || exp.totalMarks !== r.TOTAL_MARKS || exp.academicGrade !== r.ACADEMIC_GRADE || exp.standardRank !== r.STANDARD_RANK || exp.finalResult !== r.FINAL_RESULT) {
      mismatches++;
    }
  }

  db.close();
  console.log(`SQLite DB built at: ${dbPath}`);
  console.log(`Records: ${total} | Pass Rate: ${passRate}% | Low Att: ${lowAtt} | SQL vs Excel/JSON Mismatches: ${mismatches}`);
  if (mismatches > 0) process.exit(1);
}

if (require.main === module) {
  runPipeline();
}

module.exports = { runPipeline };
