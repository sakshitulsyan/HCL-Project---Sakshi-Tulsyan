const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const { DatabaseSync } = require('node:sqlite');
const { runPipeline } = require('./scripts/run_sql_pipeline');

const rootDir = __dirname;
const dbPath = path.join(rootDir, 'data', 'student_performance.db');
if (!fs.existsSync(dbPath)) {
  runPipeline(75.0);
}

const db = new DatabaseSync(dbPath, { readOnly: true });
const summaryMeta = JSON.parse(fs.readFileSync(path.join(rootDir, 'data', 'dataset_summary.json'), 'utf8'));

function loadAllStudents(threshold) {
  const rows = db.prepare(`
    SELECT
      s.STUDENT_ID AS studentId,
      s.STUDENT_NAME AS studentName,
      s.GENDER AS gender,
      p.PROGRAM_NAME AS program,
      p.ADVISOR_NAME AS advisor,
      s.SECTION AS section,
      f.SEMESTER AS semester,
      f.MATH_MARKS AS math,
      f.CORE1_MARKS AS core1,
      f.CORE2_MARKS AS core2,
      f.CORE3_MARKS AS core3,
      f.COMM_MARKS AS comm,
      f.ABSENT_SUBJECTS AS absentSubjects,
      f.MIN_SUBJECT_MARK AS minMark,
      f.TOTAL_MARKS AS totalMarks,
      f.PERCENTAGE AS percentage,
      f.ACADEMIC_GRADE AS academicGrade,
      f.STANDARD_RANK AS standardRank,
      f.DENSE_RANK AS denseRank,
      f.TIE_FLAG AS tieFlag,
      f.CLASSES_CONDUCTED AS conducted,
      f.CLASSES_ATTENDED AS attended,
      f.ATTENDANCE_PCT AS attendancePct
    FROM FACT_STUDENT_PERFORMANCE f
    JOIN DIM_STUDENT s ON f.STUDENT_ID = s.STUDENT_ID
    JOIN DIM_PROGRAM p ON s.PROGRAM_ID = p.PROGRAM_ID
    ORDER BY f.STANDARD_RANK ASC, f.ATTENDANCE_PCT DESC, s.STUDENT_ID ASC
  `).all();

  return rows.map(r => {
    const attStatus = r.attendancePct >= threshold ? 'Eligible' : 'Low Attendance';
    let finalResult = 'Pass';
    if (r.absentSubjects > 0) finalResult = 'Fail (Absent)';
    else if (r.minMark < 40 || r.percentage < 40) finalResult = 'Fail (Marks)';
    else if (r.attendancePct < threshold) finalResult = 'Detained (Low Att.)';

    const shortfall = Math.max(0, Math.ceil((threshold / 100) * r.conducted - r.attended));
    const riskTier = r.attendancePct < 60 ? 'Critical (<60%)' : r.attendancePct < 70 ? 'High (60-69%)' : 'Borderline (70-Thr)';
    return {
      ...r,
      attendanceStatus: attStatus,
      finalResult,
      shortfall,
      riskTier
    };
  });
}

function buildDashboardPayload(params) {
  const program = params.get('program') || 'All';
  const section = params.get('section') || 'All';
  const grade = params.get('grade') || 'All';
  const status = params.get('status') || 'All';
  const search = (params.get('search') || '').trim().toLowerCase();
  const threshold = Math.min(95, Math.max(50, Number(params.get('threshold') || 75)));

  const all = loadAllStudents(threshold);
  const filtered = all.filter(s => {
    if (program !== 'All' && s.program !== program) return false;
    if (section !== 'All' && s.section !== section) return false;
    if (grade !== 'All' && s.academicGrade !== grade) return false;
    if (status !== 'All' && s.finalResult !== status) return false;
    if (search && !s.studentId.toLowerCase().includes(search) && !s.studentName.toLowerCase().includes(search)) return false;
    return true;
  });

  const n = filtered.length;
  const passCount = filtered.filter(s => s.finalResult === 'Pass').length;
  const passRate = n ? Number(((passCount / n) * 100).toFixed(1)) : 0;
  const avgMarks = n ? Number((filtered.reduce((a, b) => a + b.percentage, 0) / n).toFixed(1)) : 0;
  const avgAtt = n ? Number((filtered.reduce((a, b) => a + b.attendancePct, 0) / n).toFixed(1)) : 0;
  const lowAttCount = filtered.filter(s => s.attendancePct < threshold).length;
  const absentCount = filtered.filter(s => s.absentSubjects > 0).length;

  const gradeOrder = ['A+', 'A', 'B+', 'B', 'C', 'D', 'F', 'F (AB)'];
  const gradeDist = gradeOrder.map(g => ({
    label: g,
    count: filtered.filter(s => s.academicGrade === g).length
  }));

  const subjects = [
    { key: 'math', label: 'Mathematics' },
    { key: 'core1', label: 'Core Subject I' },
    { key: 'core2', label: 'Core Subject II' },
    { key: 'core3', label: 'Applied Science' },
    { key: 'comm', label: 'Communication' }
  ];
  const subjectAverages = subjects.map(sub => {
    const vals = filtered.map(s => s[sub.key]).filter(v => v !== null);
    const avg = vals.length ? Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1)) : 0;
    const ab = filtered.filter(s => s[sub.key] === null).length;
    return { subject: sub.label, avgMarks: avg, absentCount: ab };
  });

  const programs = ['B.Tech CSE', 'B.Tech AI&DS', 'B.Tech ECE', 'B.Tech ME'];
  const programSummary = programs.map(p => {
    const list = all.filter(s => s.program === p && (section === 'All' || s.section === section));
    const cnt = list.length;
    return {
      program: p,
      count: cnt,
      avgMarks: cnt ? Number((list.reduce((a, b) => a + b.percentage, 0) / cnt).toFixed(1)) : 0,
      avgAtt: cnt ? Number((list.reduce((a, b) => a + b.attendancePct, 0) / cnt).toFixed(1)) : 0,
      passRate: cnt ? Number(((list.filter(s => s.finalResult === 'Pass').length / cnt) * 100).toFixed(1)) : 0
    };
  });

  const statusOrder = ['Pass', 'Detained (Low Att.)', 'Fail (Marks)', 'Fail (Absent)'];
  const statusBreakdown = statusOrder.map(st => ({
    status: st,
    count: filtered.filter(s => s.finalResult === st).length
  }));

  const lowAttendanceList = filtered
    .filter(s => s.attendancePct < threshold)
    .sort((a, b) => a.attendancePct - b.attendancePct || b.totalMarks - a.totalMarks);

  const toppers = [...filtered]
    .sort((a, b) => b.totalMarks - a.totalMarks || b.attendancePct - a.attendancePct)
    .slice(0, 15);

  const handCheck20 = summaryMeta.handCheckStudentIds.map(id => {
    const stu = all.find(s => s.studentId === id);
    const exp = summaryMeta.students.find(s => s.studentId === id);
    const match = stu && exp &&
      stu.totalMarks === exp.totalMarks &&
      stu.academicGrade === exp.academicGrade &&
      stu.standardRank === exp.standardRank;
    return {
      ...stu,
      expectedTotal: exp.totalMarks,
      expectedGrade: exp.academicGrade,
      expectedRank: exp.standardRank,
      expectedResult: exp.finalResult,
      checkStatus: match ? 'MATCH' : 'MISMATCH'
    };
  });

  return {
    threshold,
    kpis: { totalStudents: n, passCount, passRate, avgMarks, avgAtt, lowAttCount, absentCount },
    gradeDist,
    subjectAverages,
    programSummary,
    statusBreakdown,
    toppers,
    lowAttendanceList,
    handCheck20,
    students: filtered,
    dqSummary: {
      rawMarksRows: summaryMeta.rawMarksRows,
      rawAttendanceRows: summaryMeta.rawAttendanceRows,
      cleanStudents: summaryMeta.totalStudents,
      duplicatesRemoved: summaryMeta.duplicatesRemovedMarks + summaryMeta.duplicatesRemovedAttendance,
      whitespaceAndCaseFixes: summaryMeta.whitespaceAndCaseFixes,
      absentValuesNormalized: summaryMeta.absentValuesNormalized,
      dateFormatFixes: summaryMeta.dateFormatFixes
    }
  };
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (url.pathname === '/api/dashboard') {
    const payload = buildDashboardPayload(url.searchParams);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(payload));
    return;
  }

  if (url.pathname === '/' || url.pathname === '/index.html') {
    const html = fs.readFileSync(path.join(rootDir, 'public', 'index.html'), 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not Found');
});

const PORT = Number(process.env.PORT || 3000);
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Student Performance & Attendance Dashboard running at http://127.0.0.1:${PORT}`);
});
