const fs = require('fs');
const path = require('path');

// Deterministic PRNG (Mulberry32) so results are 100% reproducible
function mulberry32(a) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261205);
const randInt = (min, max) => Math.floor(rand() * (max - min + 1)) + min;

const firstNamesM = [
  'Aarav', 'Vivaan', 'Aditya', 'Vihaan', 'Arjun', 'Sai', 'Reyansh', 'Ayaan', 'Krishna', 'Ishaan',
  'Shaurya', 'Atharv', 'Advik', 'Pranav', 'Kabir', 'Rohan', 'Siddharth', 'Karan', 'Nikhil', 'Rahul',
  'Varun', 'Harsh', 'Dev', 'Yash', 'Manav', 'Ritik', 'Tushar', 'Gaurav', 'Ankit', 'Deepak'
];
const firstNamesF = [
  'Ananya', 'Diya', 'Saanvi', 'Aadhya', 'Kiara', 'Myra', 'Pari', 'Ira', 'Prisha', 'Riya',
  'Neha', 'Pooja', 'Sneha', 'Kavya', 'Meera', 'Tanvi', 'Shruti', 'Nandini', 'Ishita', 'Aditi',
  'Kriti', 'Simran', 'Muskan', 'Nisha', 'Swati', 'Aishwarya', 'Bhavna', 'Chhavi', 'Divya', 'Garima'
];
const lastNames = [
  'Sharma', 'Verma', 'Patel', 'Gupta', 'Singh', 'Kumar', 'Reddy', 'Nair', 'Iyer', 'Joshi',
  'Mehta', 'Malhotra', 'Kapoor', 'Agarwal', 'Bansal', 'Chauhan', 'Desai', 'Kulkarni', 'Rao', 'Mishra',
  'Tiwari', 'Pandey', 'Saxena', 'Bhatt', 'Goyal', 'Khanna', 'Menon', 'Pillai', 'Yadav', 'Choudhary'
];

const programs = ['B.Tech CSE', 'B.Tech AI&DS', 'B.Tech ECE', 'B.Tech ME'];
const sections = ['A', 'B'];
const advisors = {
  'B.Tech CSE': 'Dr. R. K. Menon',
  'B.Tech AI&DS': 'Prof. S. Deshmukh',
  'B.Tech ECE': 'Dr. A. Kulkarni',
  'B.Tech ME': 'Prof. V. Narayanan'
};

// Build 120 students (15 per Program x Section)
const students = [];
let idNum = 1001;
const usedNames = new Set();

for (const prog of programs) {
  for (const sec of sections) {
    for (let i = 0; i < 15; i++) {
      const gender = i % 2 === 0 ? 'Male' : 'Female';
      let name = '';
      do {
        const fn = gender === 'Male'
          ? firstNamesM[randInt(0, firstNamesM.length - 1)]
          : firstNamesF[randInt(0, firstNamesF.length - 1)];
        const ln = lastNames[randInt(0, lastNames.length - 1)];
        name = `${fn} ${ln}`;
      } while (usedNames.has(name));
      usedNames.add(name);

      // Program-specific baseline ability + attendance correlation
      let baseMean = 73;
      if (prog === 'B.Tech CSE') baseMean = 76;
      else if (prog === 'B.Tech AI&DS') baseMean = 75;
      else if (prog === 'B.Tech ECE') baseMean = 70;
      else baseMean = 67;

      const ability = baseMean + randInt(-18, 20);
      const clamp = (v) => Math.max(18, Math.min(99, v));

      let m1 = clamp(ability + randInt(-9, 9));
      let m2 = clamp(ability + randInt(-9, 9));
      let m3 = clamp(ability + randInt(-9, 9));
      let m4 = clamp(ability + randInt(-9, 9));
      let m5 = clamp(ability + randInt(-8, 8));

      // Attendance correlates gently with ability
      const conducted = 120;
      let attPct = Math.min(0.99, Math.max(0.58, (ability + randInt(-4, 28)) / 100));
      let attended = Math.round(attPct * conducted);

      students.push({
        studentId: `STU-${idNum++}`,
        studentName: name,
        gender,
        program: prog,
        section: sec,
        semester: '2025-26 Sem 2',
        advisor: advisors[prog],
        marks: [m1, m2, m3, m4, m5],
        conducted,
        attended
      });
    }
  }
}

// Helper to set exact marks for edge-case students
function setStudent(idx, patch) {
  Object.assign(students[idx], patch);
}

// --- INJECT DELIBERATE EDGE CASES FOR PROJECT #12 TEST CASES ---
// 1. Topper Rank 1 (Unique)
setStudent(0, { marks: [97, 96, 95, 96, 94], conducted: 120, attended: 117 }); // 478 = 95.6%, 97.5% att

// 2. Tied Rank 2 (Two students with identical 468/500 = 93.6%)
setStudent(15, { marks: [94, 95, 92, 93, 94], conducted: 120, attended: 114 }); // 468 = 93.6%
setStudent(30, { marks: [92, 96, 94, 94, 92], conducted: 120, attended: 112 }); // 468 = 93.6%

// 3. Rank 4 (456) & Rank 5 (450)
setStudent(1, { marks: [91, 92, 90, 91, 92], conducted: 120, attended: 110 }); // 456 = 91.2%
setStudent(31, { marks: [90, 91, 89, 90, 90], conducted: 120, attended: 108 }); // 450 = 90.0%

// 4. Tied Rank 6 (Two students with 445/500 = 89.0%)
setStudent(45, { marks: [89, 90, 88, 89, 89], conducted: 120, attended: 105 }); // 445 = 89.0%
setStudent(60, { marks: [91, 87, 89, 88, 90], conducted: 120, attended: 109 }); // 445 = 89.0%

// 5. Tied Rank 15 (Three students with 420/500 = 84.0%)
setStudent(16, { marks: [84, 85, 83, 84, 84], conducted: 120, attended: 102 }); // 420
setStudent(46, { marks: [82, 86, 84, 85, 83], conducted: 120, attended: 98 });  // 420
setStudent(75, { marks: [85, 83, 84, 84, 84], conducted: 120, attended: 101 }); // 420

// 6. Absent Marks cases ("AB")
setStudent(5,  { marks: [78, 'AB', 81, 75, 79], conducted: 120, attended: 96 });   // 1 subject AB (80.0% att)
setStudent(22, { marks: [65, 68, 'AB', 70, 72], conducted: 120, attended: 92 });   // 1 subject AB (76.7% att)
setStudent(52, { marks: ['AB', 55, 'AB', 60, 62], conducted: 120, attended: 84 }); // 2 subjects AB (70.0% att - both AB and low att)
setStudent(88, { marks: [72, 74, 69, 'AB', 71], conducted: 120, attended: 95 });   // 1 subject AB
setStudent(104,{ marks: ['AB', 'AB', 'AB', 'AB', 'AB'], conducted: 120, attended: 54 }); // All AB + critical attendance

// 7. Attendance Below Threshold (<75%) including High-Scoring Detained & Exact Boundary 75.0%
setStudent(8,  { marks: [88, 86, 89, 87, 85], conducted: 120, attended: 88 });   // 435 = 87.0% marks, 73.3% att -> Detained!
setStudent(18, { marks: [79, 81, 76, 80, 78], conducted: 120, attended: 89 });   // 78.8% marks, 74.2% att -> Borderline Low Att
setStudent(35, { marks: [74, 72, 75, 71, 73], conducted: 120, attended: 90 });   // 73.0% marks, 75.0% exact boundary -> Eligible Pass!
setStudent(64, { marks: [62, 65, 60, 64, 61], conducted: 120, attended: 70 });   // 62.4% marks, 58.3% att -> Critical Low Att
setStudent(95, { marks: [55, 58, 52, 54, 56], conducted: 120, attended: 78 });   // 55.0% marks, 65.0% att -> High Risk Low Att
setStudent(112,{ marks: [49, 51, 48, 50, 52], conducted: 120, attended: 66 });   // 50.0% marks, 55.0% att -> Critical Low Att

// 8. Subject-level Marks Fail (overall >= 40% but 1 subject < 40)
setStudent(25, { marks: [72, 34, 75, 70, 74], conducted: 120, attended: 100 });  // Total 325 = 65%, but Core1=34 < 40 -> Fail (Marks)
setStudent(70, { marks: [38, 62, 60, 58, 64], conducted: 120, attended: 96 });   // Total 282 = 56.4%, Math=38 < 40 -> Fail (Marks)
setStudent(98, { marks: [35, 39, 42, 38, 41], conducted: 120, attended: 91 });   // Total 195 = 39.0% -> Fail (Marks)

// Make sure no accidental ties with our intentional Rank 1, 2, 4, 5, 6, 15 totals unless intended
const reservedTotals = new Set([478, 468, 456, 450, 445, 420]);
const reservedIndices = new Set([0, 15, 30, 1, 31, 45, 60, 16, 46, 75]);
students.forEach((s, idx) => {
  if (reservedIndices.has(idx)) return;
  if (s.marks.some(m => m === 'AB')) return;
  let total = s.marks.reduce((a, b) => a + b, 0);
  while (reservedTotals.has(total) || total >= 468) {
    // nudge down slightly so Top 6 ranks remain clean & deterministic
    s.marks[4] = Math.max(20, s.marks[4] - 3);
    total = s.marks.reduce((a, b) => a + b, 0);
  }
});

// Ensure at least ~20 low-attendance students across programs
let lowAttCount = students.filter(s => s.attended / s.conducted < 0.75).length;
let cursor = 10;
while (lowAttCount < 21 && cursor < 120) {
  if (!reservedIndices.has(cursor) && students[cursor].attended / students[cursor].conducted >= 0.75 && cursor !== 35) {
    students[cursor].attended = randInt(64, 88); // 53% to 73.3%
    lowAttCount++;
  }
  cursor += 6;
}

// Compute derived metrics identically to Excel formulas & PL/SQL procedure
const THRESHOLD = 0.75;
students.forEach(s => {
  s.absentCount = s.marks.filter(m => m === 'AB').length;
  const numMarks = s.marks.map(m => (m === 'AB' ? 0 : m));
  s.minMark = s.absentCount > 0 ? 0 : Math.min(...s.marks);
  s.totalMarks = numMarks.reduce((a, b) => a + b, 0);
  s.percentage = s.totalMarks / 500;

  if (s.absentCount > 0) s.academicGrade = 'F (AB)';
  else if (s.minMark < 40) s.academicGrade = 'F';
  else if (s.percentage >= 0.90) s.academicGrade = 'A+';
  else if (s.percentage >= 0.80) s.academicGrade = 'A';
  else if (s.percentage >= 0.70) s.academicGrade = 'B+';
  else if (s.percentage >= 0.60) s.academicGrade = 'B';
  else if (s.percentage >= 0.50) s.academicGrade = 'C';
  else if (s.percentage >= 0.40) s.academicGrade = 'D';
  else s.academicGrade = 'F';

  s.attendancePct = s.attended / s.conducted;
  s.attendanceStatus = s.attendancePct >= THRESHOLD ? 'Eligible' : 'Low Attendance';

  if (s.absentCount > 0) s.finalResult = 'Fail (Absent)';
  else if (s.minMark < 40 || s.percentage < 0.40) s.finalResult = 'Fail (Marks)';
  else if (s.attendancePct < THRESHOLD) s.finalResult = 'Detained (Low Att.)';
  else s.finalResult = 'Pass';
});

// Compute Standard Rank (RANK.EQ), Dense Rank, and Tie Count
const sortedTotalsDesc = [...students].map(s => s.totalMarks).sort((a, b) => b - a);
const distinctTotalsDesc = [...new Set(sortedTotalsDesc)];
const totalFreq = {};
students.forEach(s => { totalFreq[s.totalMarks] = (totalFreq[s.totalMarks] || 0) + 1; });

students.forEach(s => {
  s.standardRank = sortedTotalsDesc.indexOf(s.totalMarks) + 1;
  s.denseRank = distinctTotalsDesc.indexOf(s.totalMarks) + 1;
  s.tieCount = totalFreq[s.totalMarks];
  s.tieFlag = s.tieCount > 1 ? `Tie (${s.tieCount})` : 'Unique';
});

// Select 20 diverse students for the HandCheck_20_Students verification sheet
const handCheckIndices = [
  0,   // Rank 1, A+, Pass
  15,  // Rank 2 (Tie), A+, Pass
  30,  // Rank 2 (Tie), A+, Pass
  45,  // Rank 6 (Tie), A, Pass
  60,  // Rank 6 (Tie), A, Pass
  8,   // High Marks (87%) but Low Attendance (73.3%) -> Detained!
  35,  // Exact 75.0% Attendance Boundary -> Pass!
  18,  // 74.2% Borderline Low Attendance -> Detained!
  64,  // 58.3% Critical Low Attendance -> Detained!
  5,   // 1 Subject AB -> Fail (Absent)
  52,  // 2 Subjects AB + Low Att -> Fail (Absent)
  104, // All 5 Subjects AB -> Fail (Absent)
  25,  // Overall 65% but 1 subject < 40 -> Fail (Marks)
  70,  // Overall 56.4% but Math=38 < 40 -> Fail (Marks)
  98,  // Overall < 40% -> Fail (Marks)
  3,   // B+ Pass
  20,  // B Pass
  50,  // C Pass
  80,  // D or C Pass
  115  // Another ME student
];
// Ensure idx 80 and 115 are distinct and valid
const handCheckStudents = handCheckIndices.map(i => students[i]);

// --- WRITE RAW CSVs (with deliberate realistic anomalies) ---
const rawMarksLines = ['Student_ID,Student_Name,Gender,Program,Section,Semester,Math_Marks,Core1_Marks,Core2_Marks,Core3_Marks,Comm_Marks,Exam_Date'];
students.forEach((s, i) => {
  let prog = s.program;
  let name = s.studentName;
  let marks = [...s.marks];
  let examDate = '2026-04-20';

  if (i === 4) prog = ' b.tech cse ';
  if (i === 32) prog = 'B.Tech ai&ds';
  if (i === 42) name = `  ${name}  `;
  if (i === 5) marks[1] = 'absent';
  if (i === 22) marks[2] = ''; // blank missing -> AB
  if (i === 52) { marks[0] = 'ab'; marks[2] = 'AB'; }
  if (i === 88) marks[3] = 'Absent';
  if (i === 11) examDate = '20/04/2026';
  if (i === 33) examDate = '20-Apr-2026';

  rawMarksLines.push([
    s.studentId, name, s.gender, prog, s.section, s.semester,
    marks[0], marks[1], marks[2], marks[3], marks[4], examDate
  ].join(','));
});
// Add 2 duplicate rows in raw_student_marks.csv
rawMarksLines.push(rawMarksLines[3]);
rawMarksLines.push(rawMarksLines[28]);

const rawAttLines = ['Student_ID,Semester,Classes_Conducted,Classes_Attended,As_Of_Date,Advisor'];
students.forEach((s, i) => {
  let asOf = '2026-04-30';
  if (i === 7) asOf = '30/04/2026';
  if (i === 29) asOf = '30-Apr-2026';
  rawAttLines.push([s.studentId, s.semester, s.conducted, s.attended, asOf, s.advisor].join(','));
});
// Add 3 duplicate rows in raw_attendance.csv
rawAttLines.push(rawAttLines[6]);
rawAttLines.push(rawAttLines[18]);
rawAttLines.push(rawAttLines[65]);

// Cleaned CSV
const cleanLines = [
  'Student_ID,Student_Name,Gender,Program,Section,Semester,Math_Marks,Core1_Marks,Core2_Marks,Core3_Marks,Comm_Marks,Absent_Subjects,Min_Subject_Mark,Total_Marks,Percentage,Academic_Grade,Standard_Rank,Dense_Rank,Tie_Flag,Classes_Conducted,Classes_Attended,Attendance_Pct,Attendance_Status,Final_Result'
];
students.forEach(s => {
  cleanLines.push([
    s.studentId, s.studentName, s.gender, s.program, s.section, s.semester,
    ...s.marks, s.absentCount, s.minMark, s.totalMarks,
    (s.percentage * 100).toFixed(1), s.academicGrade, s.standardRank, s.denseRank, s.tieFlag,
    s.conducted, s.attended, (s.attendancePct * 100).toFixed(1), s.attendanceStatus, s.finalResult
  ].join(','));
});

const outDir = path.join(__dirname, '..', 'data');
fs.writeFileSync(path.join(outDir, 'raw_student_marks.csv'), rawMarksLines.join('\n'), 'utf8');
fs.writeFileSync(path.join(outDir, 'raw_attendance.csv'), rawAttLines.join('\n'), 'utf8');
fs.writeFileSync(path.join(outDir, 'cleaned_student_performance.csv'), cleanLines.join('\n'), 'utf8');

const summary = {
  totalStudents: students.length,
  rawMarksRows: rawMarksLines.length - 1,
  rawAttendanceRows: rawAttLines.length - 1,
  duplicatesRemovedMarks: 2,
  duplicatesRemovedAttendance: 3,
  whitespaceAndCaseFixes: 3,
  absentValuesNormalized: 9,
  dateFormatFixes: 4,
  lowAttendanceCount: students.filter(s => s.attendancePct < THRESHOLD).length,
  absentStudentsCount: students.filter(s => s.absentCount > 0).length,
  passCount: students.filter(s => s.finalResult === 'Pass').length,
  passRate: +(students.filter(s => s.finalResult === 'Pass').length / students.length * 100).toFixed(2),
  avgPercentage: +(students.reduce((a, b) => a + b.percentage, 0) / students.length * 100).toFixed(2),
  avgAttendance: +(students.reduce((a, b) => a + b.attendancePct, 0) / students.length * 100).toFixed(2),
  students,
  handCheckStudentIds: handCheckStudents.map(s => s.studentId)
};

fs.writeFileSync(path.join(outDir, 'dataset_summary.json'), JSON.stringify(summary, null, 2), 'utf8');
console.log('Generated dataset summary:', {
  totalStudents: summary.totalStudents,
  passCount: summary.passCount,
  passRate: summary.passRate,
  avgPercentage: summary.avgPercentage,
  avgAttendance: summary.avgAttendance,
  lowAttendanceCount: summary.lowAttendanceCount,
  absentStudentsCount: summary.absentStudentsCount
});
