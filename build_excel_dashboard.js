const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const rootDir = path.join(__dirname, '..');
const summary = JSON.parse(fs.readFileSync(path.join(rootDir, 'data', 'dataset_summary.json'), 'utf8'));
const students = summary.students;

function escXml(v) {
  return String(v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colLetter(n) {
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

class SharedStrings {
  constructor() {
    this.map = new Map();
    this.list = [];
  }
  idx(str) {
    const key = String(str);
    if (this.map.has(key)) return this.map.get(key);
    const id = this.list.length;
    this.map.set(key, id);
    this.list.push(key);
    return id;
  }
  toXml() {
    const items = this.list
      .map(s => `<si><t xml:space="preserve">${escXml(s)}</t></si>`)
      .join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${this.list.length}" uniqueCount="${this.list.length}">${items}</sst>`;
  }
}

class SheetBuilder {
  constructor(sst, options = {}) {
    this.sst = sst;
    this.rows = new Map(); // rowNum -> Map(colNum -> cellXml)
    this.merges = [];
    this.colWidths = {};
    this.rowHeights = {};
    this.showGridLines = options.showGridLines !== undefined ? options.showGridLines : true;
    this.freezePane = options.freezePane || null; // { ySplit, topLeftCell }
    this.dataValidations = [];
    this.conditionalFormattings = [];
    this.tableIds = [];
    this.hasDrawing = false;
  }

  setColWidth(colIdx, width) {
    this.colWidths[colIdx] = width;
  }

  setRowHeight(rowIdx, height) {
    this.rowHeights[rowIdx] = height;
  }

  merge(rangeRef) {
    this.merges.push(rangeRef);
  }

  _put(r, c, xml) {
    if (!this.rows.has(r)) this.rows.set(r, new Map());
    this.rows.get(r).set(c, xml);
  }

  cellStr(r, c, val, style = 0) {
    const ref = `${colLetter(c)}${r}`;
    const idx = this.sst.idx(val);
    this._put(r, c, `<c r="${ref}" t="s" s="${style}"><v>${idx}</v></c>`);
  }

  cellNum(r, c, val, style = 0) {
    const ref = `${colLetter(c)}${r}`;
    this._put(r, c, `<c r="${ref}" s="${style}"><v>${val}</v></c>`);
  }

  cellFormulaNum(r, c, formula, cachedVal, style = 0) {
    const ref = `${colLetter(c)}${r}`;
    this._put(r, c, `<c r="${ref}" s="${style}"><f>${escXml(formula)}</f><v>${cachedVal}</v></c>`);
  }

  cellFormulaStr(r, c, formula, cachedStr, style = 0) {
    const ref = `${colLetter(c)}${r}`;
    this._put(r, c, `<c r="${ref}" t="str" s="${style}"><f>${escXml(formula)}</f><v>${escXml(cachedStr)}</v></c>`);
  }

  fillStyleRange(r1, c1, r2, c2, style) {
    for (let r = r1; r <= r2; r++) {
      for (let c = c1; c <= c2; c++) {
        if (!this.rows.has(r) || !this.rows.get(r).has(c)) {
          const ref = `${colLetter(c)}${r}`;
          this._put(r, c, `<c r="${ref}" s="${style}"/>`);
        }
      }
    }
  }

  toXml(rels = []) {
    const colsXml = Object.keys(this.colWidths).length
      ? `<cols>${Object.entries(this.colWidths)
          .sort((a, b) => Number(a[0]) - Number(b[0]))
          .map(([c, w]) => `<col min="${c}" max="${c}" width="${w}" customWidth="1"/>`)
          .join('')}</cols>`
      : '';

    const sortedRows = [...this.rows.keys()].sort((a, b) => a - b);
    const rowsXml = sortedRows
      .map(r => {
        const cellMap = this.rows.get(r);
        const sortedCols = [...cellMap.keys()].sort((a, b) => a - b);
        const cells = sortedCols.map(c => cellMap.get(c)).join('');
        const ht = this.rowHeights[r] ? ` ht="${this.rowHeights[r]}" customHeight="1"` : '';
        return `<row r="${r}"${ht}>${cells}</row>`;
      })
      .join('');

    const freezeXml = this.freezePane
      ? `<pane ySplit="${this.freezePane.ySplit}" topLeftCell="${this.freezePane.topLeftCell}" activePane="bottomLeft" state="frozen"/>`
      : '';

    const mergeXml = this.merges.length
      ? `<mergeCells count="${this.merges.length}">${this.merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`
      : '';

    const cfXml = this.conditionalFormattings.join('');

    const dvXml = this.dataValidations.length
      ? `<dataValidations count="${this.dataValidations.length}">${this.dataValidations.join('')}</dataValidations>`
      : '';

    const drawingRel = rels.find(r => r.type === 'drawing');
    const drawingXml = drawingRel ? `<drawing r:id="${drawingRel.id}"/>` : '';

    const tableRels = rels.filter(r => r.type === 'table');
    const tablePartsXml = tableRels.length
      ? `<tableParts count="${tableRels.length}">${tableRels.map(t => `<tablePart r:id="${t.id}"/>`).join('')}</tableParts>`
      : '';

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheetViews>
    <sheetView workbookViewId="0" showGridLines="${this.showGridLines ? '1' : '0'}">${freezeXml}</sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="18"/>
  ${colsXml}
  <sheetData>${rowsXml}</sheetData>
  ${mergeXml}
  ${cfXml}
  ${dvXml}
  ${drawingXml}
  ${tablePartsXml}
</worksheet>`;
  }
}

function buildStylesXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="2">
    <numFmt numFmtId="164" formatCode="0.0%"/>
    <numFmt numFmtId="165" formatCode="0.0"/>
  </numFmts>
  <fonts count="13">
    <font><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><b/><sz val="18"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><i/><sz val="10"/><color rgb="FFE2E8F0"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FF1B365D"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="9"/><color rgb="FF475569"/><name val="Calibri"/></font>
    <font><b/><sz val="20"/><color rgb="FF1B365D"/><name val="Calibri"/></font>
    <font><b/><sz val="20"/><color rgb="FF0D9488"/><name val="Calibri"/></font>
    <font><b/><sz val="20"/><color rgb="FFDC2626"/><name val="Calibri"/></font>
    <font><sz val="10"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><b/><sz val="20"/><color rgb="FFD97706"/><name val="Calibri"/></font>
  </fonts>
  <fills count="14">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1B365D"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFEBF1F8"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFFF9DB"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF2C5282"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFFFFFF"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEF2F2"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFD1FAE5"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEE2E2"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFFFBEB"/></patternFill></fill>
  </fills>
  <borders count="6">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
    </border>
    <border>
      <left style="medium"><color rgb="FF1B365D"/></left>
      <right style="medium"><color rgb="FF1B365D"/></right>
      <top style="medium"><color rgb="FF1B365D"/></top>
      <bottom style="medium"><color rgb="FF1B365D"/></bottom>
    </border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
    </border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
    </border>
    <border>
      <top style="thin"><color rgb="FF1B365D"/></top>
      <bottom style="double"><color rgb="FF1B365D"/></bottom>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="31">
    <!-- 0: Default -->
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <!-- 1: Banner Title -->
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
    <!-- 2: Banner Subtitle -->
    <xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
    <!-- 3: Filter Label -->
    <xf numFmtId="0" fontId="3" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <!-- 4: Filter Dropdown Text -->
    <xf numFmtId="0" fontId="4" fillId="4" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 5: Section Header -->
    <xf numFmtId="0" fontId="5" fillId="5" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
    <!-- 6: Table Header -->
    <xf numFmtId="0" fontId="6" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <!-- 7: KPI Card Label -->
    <xf numFmtId="0" fontId="7" fillId="6" borderId="3" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 8: KPI Card Value Int -->
    <xf numFmtId="3" fontId="8" fillId="7" borderId="4" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 9: KPI Card Value Pct -->
    <xf numFmtId="164" fontId="9" fillId="7" borderId="4" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 10: KPI Card Value Alert Red -->
    <xf numFmtId="3" fontId="10" fillId="8" borderId="4" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 11: Data Left -->
    <xf numFmtId="0" fontId="11" fillId="7" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <!-- 12: Data Center -->
    <xf numFmtId="0" fontId="11" fillId="7" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 13: Data Int -->
    <xf numFmtId="3" fontId="11" fillId="7" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <!-- 14: Data Pct -->
    <xf numFmtId="164" fontId="11" fillId="7" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <!-- 15: Data Dec1 -->
    <xf numFmtId="165" fontId="11" fillId="7" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <!-- 16: Pass Badge -->
    <xf numFmtId="0" fontId="3" fillId="9" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 17: Warn Badge -->
    <xf numFmtId="0" fontId="3" fillId="10" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 18: Fail Badge -->
    <xf numFmtId="0" fontId="3" fillId="11" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 19: Zebra Left -->
    <xf numFmtId="0" fontId="11" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <!-- 20: Zebra Center -->
    <xf numFmtId="0" fontId="11" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 21: Zebra Int -->
    <xf numFmtId="3" fontId="11" fillId="6" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <!-- 22: Zebra Pct -->
    <xf numFmtId="164" fontId="11" fillId="6" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <!-- 23: Summary Label -->
    <xf numFmtId="0" fontId="3" fillId="12" borderId="5" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <!-- 24: Summary Int -->
    <xf numFmtId="3" fontId="3" fillId="12" borderId="5" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <!-- 25: Summary Pct -->
    <xf numFmtId="164" fontId="3" fillId="12" borderId="5" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <!-- 26: Summary Dec1 -->
    <xf numFmtId="165" fontId="3" fillId="12" borderId="5" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <!-- 27: KPI Card Value Amber -->
    <xf numFmtId="3" fontId="12" fillId="13" borderId="4" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 28: Doc Wrap Left -->
    <xf numFmtId="0" fontId="11" fillId="7" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1"/></xf>
    <!-- 29: Filter Threshold Pct Input -->
    <xf numFmtId="164" fontId="4" fillId="4" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 30: Dashboard Canvas Fill -->
    <xf numFmtId="0" fontId="0" fillId="6" borderId="0" xfId="0" applyFill="1"/>
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
  <dxfs count="3">
    <dxf>
      <font><color rgb="FF9C0006"/></font>
      <fill><patternFill patternType="solid"><fgColor rgb="FFFFC7CE"/></patternFill></fill>
    </dxf>
    <dxf>
      <font><color rgb="FF006100"/></font>
      <fill><patternFill patternType="solid"><fgColor rgb="FFC6EFCE"/></patternFill></fill>
    </dxf>
    <dxf>
      <font><color rgb="FF9C6500"/></font>
      <fill><patternFill patternType="solid"><fgColor rgb="FFFFEB9C"/></patternFill></fill>
    </dxf>
  </dxfs>
  <tableStyles count="0" defaultTableStyle="TableStyleMedium9" defaultPivotStyle="PivotStyleLight16"/>
</styleSheet>`;
}

// ---------- HELPER STATS FOR INITIAL CACHED VALUES ----------
const gradesOrder = ['A+', 'A', 'B+', 'B', 'C', 'D', 'F', 'F (AB)'];
const gradeCounts = gradesOrder.map(g => students.filter(s => s.academicGrade === g).length);
const progNames = ['B.Tech CSE', 'B.Tech AI&DS', 'B.Tech ECE', 'B.Tech ME'];
const progStats = progNames.map(p => {
  const list = students.filter(s => s.program === p);
  const avgM = list.reduce((a, b) => a + b.percentage, 0) / list.length;
  const avgA = list.reduce((a, b) => a + b.attendancePct, 0) / list.length;
  const passR = list.filter(s => s.finalResult === 'Pass').length / list.length;
  return { program: p, count: list.length, avgM, avgA, passR };
});
const subjDefs = [
  { name: 'Mathematics', col: 'G', idx: 0 },
  { name: 'Core Subject I', col: 'H', idx: 1 },
  { name: 'Core Subject II', col: 'I', idx: 2 },
  { name: 'Applied Science', col: 'J', idx: 3 },
  { name: 'Communication', col: 'K', idx: 4 }
];
const subjStats = subjDefs.map(sd => {
  const nums = students.map(s => s.marks[sd.idx]).filter(v => typeof v === 'number');
  const ab = students.filter(s => s.marks[sd.idx] === 'AB').length;
  const avg = nums.reduce((a, b) => a + b, 0) / nums.length;
  return { ...sd, avg, ab };
});
const statusOrder = ['Pass', 'Detained (Low Att.)', 'Fail (Marks)', 'Fail (Absent)'];
const statusCounts = statusOrder.map(st => students.filter(s => s.finalResult === st).length);

const attBands = [
  { label: '90% - 100%', min: 0.90, max: 1.01 },
  { label: '80% - 89.9%', min: 0.80, max: 0.90 },
  { label: '75% - 79.9%', min: 0.75, max: 0.80 },
  { label: 'Below 75% (Low)', min: 0.0, max: 0.75 }
];
const bandStats = attBands.map(b => {
  const list = students.filter(s => s.attendancePct >= b.min && s.attendancePct < b.max);
  const avgM = list.length ? list.reduce((a, x) => a + x.percentage, 0) / list.length : 0;
  return { ...b, count: list.length, avgM };
});

// Top 15 overall sorted by Total desc, then Attendance desc
const rankedStudents = [...students].sort((a, b) =>
  b.totalMarks - a.totalMarks || b.attendancePct - a.attendancePct || a.studentId.localeCompare(b.studentId)
);

// Low attendance list sorted by Attendance asc
const lowAttStudents = [...students]
  .filter(s => s.attendancePct < 0.75)
  .sort((a, b) => a.attendancePct - b.attendancePct || b.totalMarks - a.totalMarks);

const sst = new SharedStrings();

// ============================================================
// SHEET 1: Dashboard
// ============================================================
const sDash = new SheetBuilder(sst, { showGridLines: false });
sDash.fillStyleRange(1, 1, 58, 15, 30);
[3, 18, 18, 15, 16, 15, 15, 3, 18, 16, 15, 15, 15, 15, 3].forEach((w, i) => sDash.setColWidth(i + 1, w));
sDash.setRowHeight(1, 32);
sDash.setRowHeight(2, 20);
sDash.setRowHeight(4, 24);
sDash.setRowHeight(6, 20);
sDash.setRowHeight(7, 36);
sDash.setRowHeight(9, 22);
sDash.setRowHeight(42, 22);
sDash.setRowHeight(43, 22);

// Title Banner
for (let c = 2; c <= 14; c++) {
  sDash.cellStr(1, c, c === 2 ? 'STUDENT PERFORMANCE & ATTENDANCE DASHBOARD' : '', 1);
  sDash.cellStr(2, c, c === 2 ? 'Academic Year 2025-26 (Sem 2)  |  Interactive Excel Analytics  |  Use Yellow Controls Below to Filter' : '', 2);
}
sDash.merge('B1:N1');
sDash.merge('B2:N2');

// Interactive Filter Controls Row 4
sDash.cellStr(4, 2, 'Program Filter:', 3);
sDash.cellStr(4, 3, 'All Programs', 4);
sDash.cellStr(4, 5, 'Section Filter:', 3);
sDash.cellStr(4, 6, 'All', 4);
sDash.cellStr(4, 8, 'Att. Threshold:', 3);
sDash.cellNum(4, 9, 0.75, 29);
sDash.cellStr(4, 11, 'Last Refreshed:', 3);
sDash.cellStr(4, 12, '2026-04-30', 12);
sDash.merge('L4:N4');

sDash.dataValidations.push(
  `<dataValidation type="list" allowBlank="0" showInputMessage="1" showErrorMessage="1" sqref="C4"><formula1>"All Programs,B.Tech CSE,B.Tech AI&amp;DS,B.Tech ECE,B.Tech ME"</formula1></dataValidation>`,
  `<dataValidation type="list" allowBlank="0" showInputMessage="1" showErrorMessage="1" sqref="F4"><formula1>"All,A,B"</formula1></dataValidation>`
);

// 6 KPI Cards (Rows 6-7, across B-N in pairs of 2 columns)
const kpiCards = [
  { c1: 2, c2: 3, label: 'TOTAL STUDENTS', formula: 'Analytics_Engine!C6', val: summary.totalStudents, style: 8 },
  { c1: 4, c2: 5, label: 'OVERALL PASS RATE', formula: 'Analytics_Engine!C8', val: summary.passRate / 100, style: 9 },
  { c1: 6, c2: 7, label: 'AVERAGE MARKS %', formula: 'Analytics_Engine!C9', val: summary.avgPercentage / 100, style: 9 },
  { c1: 9, c2: 10, label: 'AVG ATTENDANCE %', formula: 'Analytics_Engine!C10', val: summary.avgAttendance / 100, style: 9 },
  { c1: 11, c2: 12, label: 'LOW ATTENDANCE (<THR)', formula: 'Analytics_Engine!C11', val: summary.lowAttendanceCount, style: 27 },
  { c1: 13, c2: 14, label: 'ABSENT (AB) CASES', formula: 'Analytics_Engine!C12', val: summary.absentStudentsCount, style: 10 }
];
kpiCards.forEach(k => {
  sDash.cellStr(6, k.c1, k.label, 7);
  sDash.cellStr(6, k.c2, '', 7);
  sDash.cellFormulaNum(7, k.c1, k.formula, k.val, k.style);
  sDash.cellStr(7, k.c2, '', k.style);
  sDash.merge(`${colLetter(k.c1)}6:${colLetter(k.c2)}6`);
  sDash.merge(`${colLetter(k.c1)}7:${colLetter(k.c2)}7`);
});

// Chart Section Header
for (let c = 2; c <= 14; c++) {
  sDash.cellStr(9, c, c === 2 ? 'VISUAL ANALYTICS (LIVE-LINKED TO PROGRAM & SECTION FILTERS)' : '', 5);
}
sDash.merge('B9:N9');

// Bottom Tables on Dashboard (Rows 42..54)
for (let c = 2; c <= 7; c++) sDash.cellStr(42, c, c === 2 ? 'TOP 10 PERFORMERS (TIE-AWARE LEADERBOARD)' : '', 5);
sDash.merge('B42:G42');
for (let c = 9; c <= 14; c++) sDash.cellStr(42, c, c === 9 ? 'CRITICAL LOW-ATTENDANCE ALERTS (SEE FULL LIST TAB)' : '', 5);
sDash.merge('I42:N42');

const topHdr = ['Rank', 'Student ID', 'Student Name', 'Program', 'Total / 500', 'Grade'];
topHdr.forEach((h, i) => sDash.cellStr(43, 2 + i, h, 6));
for (let i = 0; i < 10; i++) {
  const r = 44 + i;
  const tr = 5 + i; // row on Toppers_And_Rankings
  const st = rankedStudents[i];
  const zebra = i % 2 === 1;
  sDash.cellFormulaNum(r, 2, `Toppers_And_Rankings!A${tr}`, st.standardRank, zebra ? 20 : 12);
  sDash.cellFormulaStr(r, 3, `Toppers_And_Rankings!B${tr}`, st.studentId, zebra ? 20 : 12);
  sDash.cellFormulaStr(r, 4, `Toppers_And_Rankings!C${tr}`, st.studentName, zebra ? 19 : 11);
  sDash.cellFormulaStr(r, 5, `Toppers_And_Rankings!D${tr}`, st.program, zebra ? 20 : 12);
  sDash.cellFormulaNum(r, 6, `Toppers_And_Rankings!G${tr}`, st.totalMarks, zebra ? 21 : 13);
  sDash.cellFormulaStr(r, 7, `Toppers_And_Rankings!I${tr}`, st.academicGrade, 16);
}

const lowHdr = ['Student ID', 'Student Name', 'Program', 'Marks %', 'Att. %', 'Risk Tier'];
lowHdr.forEach((h, i) => sDash.cellStr(43, 9 + i, h, 6));
for (let i = 0; i < 10; i++) {
  const r = 44 + i;
  const lr = 4 + i; // row on Low_Attendance_List
  const st = lowAttStudents[i];
  const zebra = i % 2 === 1;
  const tier = st.attendancePct < 0.60 ? 'Critical (<60%)' : st.attendancePct < 0.70 ? 'High (60-69%)' : 'Borderline (70-74.9%)';
  sDash.cellFormulaStr(r, 9, `Low_Attendance_List!A${lr}`, st.studentId, zebra ? 20 : 12);
  sDash.cellFormulaStr(r, 10, `Low_Attendance_List!B${lr}`, st.studentName, zebra ? 19 : 11);
  sDash.cellFormulaStr(r, 11, `Low_Attendance_List!C${lr}`, st.program, zebra ? 20 : 12);
  sDash.cellFormulaNum(r, 12, `Low_Attendance_List!E${lr}`, st.percentage, zebra ? 22 : 14);
  sDash.cellFormulaNum(r, 13, `Low_Attendance_List!H${lr}`, st.attendancePct, zebra ? 22 : 14);
  sDash.cellFormulaStr(r, 14, `Low_Attendance_List!J${lr}`, tier, st.attendancePct < 0.60 ? 18 : 17);
}
sDash.hasDrawing = true;

// ============================================================
// SHEET 2: Student_Master (120 Cleaned Records)
// ============================================================
const sMaster = new SheetBuilder(sst, { freezePane: { ySplit: 1, topLeftCell: 'A2' } });
const masterHeaders = [
  'Student_ID', 'Student_Name', 'Gender', 'Program', 'Section', 'Semester',
  'Math_Marks', 'Core1_Marks', 'Core2_Marks', 'Core3_Marks', 'Comm_Marks',
  'Absent_Subjects', 'Min_Subject_Mark', 'Total_Marks', 'Percentage',
  'Academic_Grade', 'Standard_Rank', 'Tie_Flag',
  'Classes_Conducted', 'Classes_Attended', 'Attendance_Pct', 'Attendance_Status', 'Final_Result'
];
const masterWidths = [12, 20, 10, 14, 9, 15, 12, 12, 12, 12, 12, 15, 16, 13, 12, 15, 14, 12, 17, 16, 14, 17, 20];
masterWidths.forEach((w, i) => sMaster.setColWidth(i + 1, w));
sMaster.setRowHeight(1, 28);
masterHeaders.forEach((h, i) => sMaster.cellStr(1, i + 1, h, 6));

students.forEach((s, idx) => {
  const r = idx + 2;
  const z = idx % 2 === 1;
  sMaster.cellStr(r, 1, s.studentId, z ? 20 : 12);
  sMaster.cellStr(r, 2, s.studentName, z ? 19 : 11);
  sMaster.cellStr(r, 3, s.gender, z ? 20 : 12);
  sMaster.cellStr(r, 4, s.program, z ? 20 : 12);
  sMaster.cellStr(r, 5, s.section, z ? 20 : 12);
  sMaster.cellStr(r, 6, s.semester, z ? 20 : 12);

  s.marks.forEach((m, mi) => {
    if (m === 'AB') sMaster.cellStr(r, 7 + mi, 'AB', 18);
    else sMaster.cellNum(r, 7 + mi, m, m < 40 ? 18 : (z ? 21 : 13));
  });

  sMaster.cellFormulaNum(r, 12, `COUNTIF(G${r}:K${r},"AB")`, s.absentCount, s.absentCount > 0 ? 18 : (z ? 21 : 13));
  sMaster.cellFormulaNum(r, 13, `IF(L${r}>0,0,MIN(G${r}:K${r}))`, s.minMark, s.minMark < 40 ? 18 : (z ? 21 : 13));
  sMaster.cellFormulaNum(r, 14, `SUM(G${r}:K${r})`, s.totalMarks, z ? 21 : 13);
  sMaster.cellFormulaNum(r, 15, `N${r}/500`, s.percentage, z ? 22 : 14);
  sMaster.cellFormulaStr(
    r, 16,
    `IF(L${r}>0,"F (AB)",IF(M${r}<40,"F",IF(O${r}>=0.9,"A+",IF(O${r}>=0.8,"A",IF(O${r}>=0.7,"B+",IF(O${r}>=0.6,"B",IF(O${r}>=0.5,"C",IF(O${r}>=0.4,"D","F"))))))))`,
    s.academicGrade,
    s.academicGrade.startsWith('F') ? 18 : 12
  );
  sMaster.cellFormulaNum(r, 17, `RANK(N${r},$N$2:$N$121,0)`, s.standardRank, z ? 21 : 13);
  sMaster.cellFormulaStr(
    r, 18,
    `IF(COUNTIF($N$2:$N$121,N${r})>1,"Tie ("&COUNTIF($N$2:$N$121,N${r})&")","Unique")`,
    s.tieFlag,
    s.tieCount > 1 ? 17 : (z ? 20 : 12)
  );
  sMaster.cellNum(r, 19, s.conducted, z ? 21 : 13);
  sMaster.cellNum(r, 20, s.attended, z ? 21 : 13);
  sMaster.cellFormulaNum(r, 21, `T${r}/S${r}`, s.attendancePct, z ? 22 : 14);
  sMaster.cellFormulaStr(
    r, 22,
    `IF(U${r}>=Dashboard!$I$4,"Eligible","Low Attendance")`,
    s.attendanceStatus,
    s.attendanceStatus === 'Eligible' ? 16 : 18
  );
  sMaster.cellFormulaStr(
    r, 23,
    `IF(L${r}>0,"Fail (Absent)",IF(OR(M${r}<40,O${r}<0.4),"Fail (Marks)",IF(U${r}<Dashboard!$I$4,"Detained (Low Att.)","Pass")))`,
    s.finalResult,
    s.finalResult === 'Pass' ? 16 : s.finalResult.startsWith('Detained') ? 17 : 18
  );
});

sMaster.conditionalFormattings.push(
  `<conditionalFormatting sqref="V2:V121"><cfRule type="cellIs" dxfId="0" priority="1" operator="equal"><formula>"Low Attendance"</formula></cfRule><cfRule type="cellIs" dxfId="1" priority="2" operator="equal"><formula>"Eligible"</formula></cfRule></conditionalFormatting>`,
  `<conditionalFormatting sqref="W2:W121"><cfRule type="cellIs" dxfId="1" priority="3" operator="equal"><formula>"Pass"</formula></cfRule><cfRule type="beginsWith" dxfId="2" priority="4" operator="beginsWith" text="Detained"><formula>LEFT(W2,8)="Detained"</formula></cfRule><cfRule type="beginsWith" dxfId="0" priority="5" operator="beginsWith" text="Fail"><formula>LEFT(W2,4)="Fail"</formula></cfRule></conditionalFormatting>`
);
sMaster.tableIds.push(1);

// ============================================================
// SHEET 3: Low_Attendance_List
// ============================================================
const sLow = new SheetBuilder(sst, { freezePane: { ySplit: 3, topLeftCell: 'A4' } });
[12, 20, 14, 9, 12, 16, 16, 14, 18, 20, 28].forEach((w, i) => sLow.setColWidth(i + 1, w));
sLow.setRowHeight(1, 28);
sLow.setRowHeight(2, 20);
sLow.setRowHeight(3, 26);

for (let c = 1; c <= 11; c++) {
  sLow.cellStr(1, c, c === 1 ? 'LOW ATTENDANCE ALERT LIST (BELOW 75% THRESHOLD)' : '', 1);
  sLow.cellStr(2, c, c === 1 ? `Total Flagged Students: ${lowAttStudents.length}  |  Sorted Most Critical First  |  Formulas Live-Linked to Student_Master` : '', 2);
}
sLow.merge('A1:K1');
sLow.merge('A2:K2');

const lowListHeaders = [
  'Student_ID', 'Student_Name', 'Program', 'Section', 'Marks_Pct',
  'Classes_Conducted', 'Classes_Attended', 'Attendance_Pct',
  'Shortfall_Classes', 'Risk_Tier', 'Recommended_Action'
];
lowListHeaders.forEach((h, i) => sLow.cellStr(3, i + 1, h, 6));

const idToMasterRow = {};
students.forEach((s, i) => { idToMasterRow[s.studentId] = i + 2; });

lowAttStudents.forEach((s, idx) => {
  const r = idx + 4;
  const mr = idToMasterRow[s.studentId];
  const z = idx % 2 === 1;
  const shortfall = Math.max(0, Math.ceil(0.75 * s.conducted - s.attended));
  const tier = s.attendancePct < 0.60 ? 'Critical (<60%)' : s.attendancePct < 0.70 ? 'High (60-69%)' : 'Borderline (70-74.9%)';
  const action = s.attendancePct < 0.60
    ? 'Parent Meet + Dean Review'
    : s.attendancePct < 0.70
      ? 'Mandatory Counseling + Condonation Check'
      : 'Advisor Warning + Remedial Attendance';

  sLow.cellStr(r, 1, s.studentId, z ? 20 : 12);
  sLow.cellFormulaStr(r, 2, `INDEX(Student_Master!$B$2:$B$121,MATCH(A${r},Student_Master!$A$2:$A$121,0))`, s.studentName, z ? 19 : 11);
  sLow.cellFormulaStr(r, 3, `INDEX(Student_Master!$D$2:$D$121,MATCH(A${r},Student_Master!$A$2:$A$121,0))`, s.program, z ? 20 : 12);
  sLow.cellFormulaStr(r, 4, `INDEX(Student_Master!$E$2:$E$121,MATCH(A${r},Student_Master!$A$2:$A$121,0))`, s.section, z ? 20 : 12);
  sLow.cellFormulaNum(r, 5, `INDEX(Student_Master!$O$2:$O$121,MATCH(A${r},Student_Master!$A$2:$A$121,0))`, s.percentage, z ? 22 : 14);
  sLow.cellFormulaNum(r, 6, `INDEX(Student_Master!$S$2:$S$121,MATCH(A${r},Student_Master!$A$2:$A$121,0))`, s.conducted, z ? 21 : 13);
  sLow.cellFormulaNum(r, 7, `INDEX(Student_Master!$T$2:$T$121,MATCH(A${r},Student_Master!$A$2:$A$121,0))`, s.attended, z ? 21 : 13);
  sLow.cellFormulaNum(r, 8, `G${r}/F${r}`, s.attendancePct, 18);
  sLow.cellFormulaNum(r, 9, `MAX(0,ROUNDUP(Dashboard!$I$4*F${r}-G${r},0))`, shortfall, z ? 21 : 13);
  sLow.cellFormulaStr(r, 10, `IF(H${r}<0.6,"Critical (<60%)",IF(H${r}<0.7,"High (60-69%)","Borderline (70-74.9%)"))`, tier, s.attendancePct < 0.60 ? 18 : 17);
  sLow.cellFormulaStr(r, 11, `IF(H${r}<0.6,"Parent Meet + Dean Review",IF(H${r}<0.7,"Mandatory Counseling + Condonation Check","Advisor Warning + Remedial Attendance"))`, action, z ? 19 : 11);
});
sLow.tableIds.push(2);

// ============================================================
// SHEET 4: Toppers_And_Rankings
// ============================================================
const sTop = new SheetBuilder(sst, { freezePane: { ySplit: 4, topLeftCell: 'A5' } });
[12, 13, 20, 14, 9, 13, 13, 12, 13, 14, 15, 18].forEach((w, i) => sTop.setColWidth(i + 1, w));
sTop.setRowHeight(1, 28);
sTop.setRowHeight(3, 22);
sTop.setRowHeight(4, 24);

for (let c = 1; c <= 12; c++) {
  sTop.cellStr(1, c, c === 1 ? 'TOPPERS LEADERBOARD & TIE-IN-RANK ANALYSIS' : '', 1);
  sTop.cellStr(3, c, c === 1 ? 'OVERALL TOP 15 PERFORMERS (STANDARD RANK & DENSE RANK WITH EXPLICIT TIE HANDLING)' : '', 5);
}
sTop.merge('A1:L1');
sTop.merge('A3:L3');

const topSheetHdr = [
  'Standard_Rank', 'Student_ID', 'Student_Name', 'Program', 'Section',
  'Dense_Rank', 'Total_Marks', 'Percentage', 'Academic_Grade', 'Attendance_Pct', 'Tie_Status', 'Final_Result'
];
topSheetHdr.forEach((h, i) => sTop.cellStr(4, i + 1, h, 6));

for (let i = 0; i < 15; i++) {
  const r = 5 + i;
  const s = rankedStudents[i];
  const z = i % 2 === 1;
  sTop.cellFormulaNum(r, 1, `INDEX(Student_Master!$Q$2:$Q$121,MATCH(B${r},Student_Master!$A$2:$A$121,0))`, s.standardRank, z ? 20 : 12);
  sTop.cellStr(r, 2, s.studentId, z ? 20 : 12);
  sTop.cellFormulaStr(r, 3, `INDEX(Student_Master!$B$2:$B$121,MATCH(B${r},Student_Master!$A$2:$A$121,0))`, s.studentName, z ? 19 : 11);
  sTop.cellFormulaStr(r, 4, `INDEX(Student_Master!$D$2:$D$121,MATCH(B${r},Student_Master!$A$2:$A$121,0))`, s.program, z ? 20 : 12);
  sTop.cellFormulaStr(r, 5, `INDEX(Student_Master!$E$2:$E$121,MATCH(B${r},Student_Master!$A$2:$A$121,0))`, s.section, z ? 20 : 12);
  sTop.cellNum(r, 6, s.denseRank, z ? 21 : 13);
  sTop.cellFormulaNum(r, 7, `INDEX(Student_Master!$N$2:$N$121,MATCH(B${r},Student_Master!$A$2:$A$121,0))`, s.totalMarks, z ? 21 : 13);
  sTop.cellFormulaNum(r, 8, `INDEX(Student_Master!$O$2:$O$121,MATCH(B${r},Student_Master!$A$2:$A$121,0))`, s.percentage, z ? 22 : 14);
  sTop.cellFormulaStr(r, 9, `INDEX(Student_Master!$P$2:$P$121,MATCH(B${r},Student_Master!$A$2:$A$121,0))`, s.academicGrade, 16);
  sTop.cellFormulaNum(r, 10, `INDEX(Student_Master!$U$2:$U$121,MATCH(B${r},Student_Master!$A$2:$A$121,0))`, s.attendancePct, z ? 22 : 14);
  sTop.cellFormulaStr(r, 11, `INDEX(Student_Master!$R$2:$R$121,MATCH(B${r},Student_Master!$A$2:$A$121,0))`, s.tieFlag, s.tieCount > 1 ? 17 : 12);
  sTop.cellFormulaStr(r, 12, `INDEX(Student_Master!$W$2:$W$121,MATCH(B${r},Student_Master!$A$2:$A$121,0))`, s.finalResult, s.finalResult === 'Pass' ? 16 : 17);
}

// Program-wise Top 3 Toppers Block
sTop.setRowHeight(22, 22);
sTop.setRowHeight(23, 24);
for (let c = 1; c <= 9; c++) sTop.cellStr(22, c, c === 1 ? 'PROGRAM-WISE TOP 3 PERFORMERS' : '', 5);
sTop.merge('A22:I22');
['Program', 'Program_Rank', 'Student_ID', 'Student_Name', 'Section', 'Total_Marks', 'Percentage', 'Attendance_Pct', 'Final_Result'].forEach((h, i) => sTop.cellStr(23, i + 1, h, 6));

let prRow = 24;
progNames.forEach(p => {
  const pTop = rankedStudents.filter(s => s.program === p && s.finalResult === 'Pass').slice(0, 3);
  pTop.forEach((s, k) => {
    const z = prRow % 2 === 1;
    sTop.cellStr(prRow, 1, p, z ? 20 : 12);
    sTop.cellNum(prRow, 2, k + 1, z ? 20 : 12);
    sTop.cellStr(prRow, 3, s.studentId, z ? 20 : 12);
    sTop.cellFormulaStr(prRow, 4, `INDEX(Student_Master!$B$2:$B$121,MATCH(C${prRow},Student_Master!$A$2:$A$121,0))`, s.studentName, z ? 19 : 11);
    sTop.cellFormulaStr(prRow, 5, `INDEX(Student_Master!$E$2:$E$121,MATCH(C${prRow},Student_Master!$A$2:$A$121,0))`, s.section, z ? 20 : 12);
    sTop.cellFormulaNum(prRow, 6, `INDEX(Student_Master!$N$2:$N$121,MATCH(C${prRow},Student_Master!$A$2:$A$121,0))`, s.totalMarks, z ? 21 : 13);
    sTop.cellFormulaNum(prRow, 7, `INDEX(Student_Master!$O$2:$O$121,MATCH(C${prRow},Student_Master!$A$2:$A$121,0))`, s.percentage, z ? 22 : 14);
    sTop.cellFormulaNum(prRow, 8, `INDEX(Student_Master!$U$2:$U$121,MATCH(C${prRow},Student_Master!$A$2:$A$121,0))`, s.attendancePct, z ? 22 : 14);
    sTop.cellFormulaStr(prRow, 9, `INDEX(Student_Master!$W$2:$W$121,MATCH(C${prRow},Student_Master!$A$2:$A$121,0))`, s.finalResult, 16);
    prRow++;
  });
});

// ============================================================
// SHEET 5: HandCheck_20_Students (Verification Requirement!)
// ============================================================
const sHand = new SheetBuilder(sst, { freezePane: { ySplit: 4, topLeftCell: 'A5' } });
[12, 18, 22, 12, 12, 11, 11, 12, 12, 11, 11, 18, 18, 11, 11, 14].forEach((w, i) => sHand.setColWidth(i + 1, w));
sHand.setRowHeight(1, 28);
sHand.setRowHeight(2, 22);
sHand.setRowHeight(4, 28);

for (let c = 1; c <= 16; c++) {
  sHand.cellStr(1, c, c === 1 ? '20-STUDENT HAND-CHECK GRADE & EDGE-CASE VERIFICATION' : '', 1);
}
sHand.merge('A1:P1');

sHand.cellStr(2, 1, 'Verified Sample:', 3);
sHand.cellFormulaNum(2, 2, 'COUNTA(A5:A24)', 20, 12);
sHand.cellStr(2, 3, 'Total Matches:', 3);
sHand.cellFormulaNum(2, 4, 'COUNTIF(P5:P24,"MATCH")', 20, 16);
sHand.cellStr(2, 5, 'Mismatches:', 3);
sHand.cellFormulaNum(2, 6, 'COUNTIF(P5:P24,"MISMATCH")', 0, 16);
sHand.cellStr(2, 7, 'Acceptance Criteria:', 3);
sHand.cellFormulaStr(2, 8, 'IF(COUNTIF(P5:P24,"MATCH")=20,"PASSED (20/20 MATCH)","CHECK FAILURES")', 'PASSED (20/20 MATCH)', 16);
sHand.merge('H2:P2');

const handHeaders = [
  'Student_ID', 'Student_Name', 'Test_Case_Scenario',
  'Formula_Total', 'Hand_Total', 'Formula_Pct', 'Hand_Pct',
  'Formula_Att%', 'Hand_Att%', 'Formula_Grade', 'Hand_Grade',
  'Formula_Result', 'Hand_Result', 'Formula_Rank', 'Hand_Rank', 'Check_Status'
];
handHeaders.forEach((h, i) => sHand.cellStr(4, i + 1, h, 6));

const handCheckNotes = {
  'STU-1001': 'Rank 1 Topper (A+)',
  'STU-1016': 'Tied Rank 2 (468/500)',
  'STU-1031': 'Tied Rank 2 (468/500)',
  'STU-1046': 'Tied Rank 6 (445/500)',
  'STU-1061': 'Tied Rank 6 (445/500)',
  'STU-1009': '87% Marks + 73.3% Att (Detained)',
  'STU-1036': 'Exact 75.0% Att Boundary (Eligible)',
  'STU-1019': '74.2% Borderline Low Att',
  'STU-1065': '58.3% Critical Low Att',
  'STU-1006': '1 Subject AB (Absent Fail)',
  'STU-1053': '2 Subjects AB + Low Att',
  'STU-1105': 'All 5 Subjects AB + Critical Att',
  'STU-1026': '65% Avg but Core1=34 (<40 Fail)',
  'STU-1071': '56.4% Avg but Math=38 (<40 Fail)',
  'STU-1099': 'Overall <40% Marks Fail',
  'STU-1004': 'Standard B+ Pass',
  'STU-1021': 'Standard Pass Sample',
  'STU-1051': 'Standard Pass Sample',
  'STU-1081': 'Standard Pass Sample',
  'STU-1116': 'Mechanical Dept Sample'
};

summary.handCheckStudentIds.forEach((sid, idx) => {
  const r = 5 + idx;
  const s = students.find(x => x.studentId === sid);
  const z = idx % 2 === 1;
  sHand.cellStr(r, 1, s.studentId, z ? 20 : 12);
  sHand.cellFormulaStr(r, 2, `INDEX(Student_Master!$B$2:$B$121,MATCH(A${r},Student_Master!$A$2:$A$121,0))`, s.studentName, z ? 19 : 11);
  sHand.cellStr(r, 3, handCheckNotes[s.studentId] || 'Standard Sample', z ? 19 : 11);
  sHand.cellFormulaNum(r, 4, `INDEX(Student_Master!$N$2:$N$121,MATCH(A${r},Student_Master!$A$2:$A$121,0))`, s.totalMarks, z ? 21 : 13);
  sHand.cellNum(r, 5, s.totalMarks, z ? 21 : 13);
  sHand.cellFormulaNum(r, 6, `INDEX(Student_Master!$O$2:$O$121,MATCH(A${r},Student_Master!$A$2:$A$121,0))`, s.percentage, z ? 22 : 14);
  sHand.cellNum(r, 7, Number(s.percentage.toFixed(4)), z ? 22 : 14);
  sHand.cellFormulaNum(r, 8, `INDEX(Student_Master!$U$2:$U$121,MATCH(A${r},Student_Master!$A$2:$A$121,0))`, s.attendancePct, z ? 22 : 14);
  sHand.cellNum(r, 9, Number(s.attendancePct.toFixed(4)), z ? 22 : 14);
  sHand.cellFormulaStr(r, 10, `INDEX(Student_Master!$P$2:$P$121,MATCH(A${r},Student_Master!$A$2:$A$121,0))`, s.academicGrade, z ? 20 : 12);
  sHand.cellStr(r, 11, s.academicGrade, z ? 20 : 12);
  sHand.cellFormulaStr(r, 12, `INDEX(Student_Master!$W$2:$W$121,MATCH(A${r},Student_Master!$A$2:$A$121,0))`, s.finalResult, z ? 20 : 12);
  sHand.cellStr(r, 13, s.finalResult, z ? 20 : 12);
  sHand.cellFormulaNum(r, 14, `INDEX(Student_Master!$Q$2:$Q$121,MATCH(A${r},Student_Master!$A$2:$A$121,0))`, s.standardRank, z ? 21 : 13);
  sHand.cellNum(r, 15, s.standardRank, z ? 21 : 13);
  sHand.cellFormulaStr(
    r, 16,
    `IF(AND(D${r}=E${r},ABS(F${r}-G${r})<0.001,ABS(H${r}-I${r})<0.001,J${r}=K${r},L${r}=M${r},N${r}=O${r}),"MATCH","MISMATCH")`,
    'MATCH',
    16
  );
});
sHand.tableIds.push(3);

// ============================================================
// SHEET 6: Analytics_Engine (Dynamic Pivot/Aggregation Engine)
// ============================================================
const sEngine = new SheetBuilder(sst);
[4, 24, 16, 16, 16, 16].forEach((w, i) => sEngine.setColWidth(i + 1, w));
sEngine.setRowHeight(1, 26);
for (let c = 1; c <= 6; c++) sEngine.cellStr(1, c, c === 1 ? 'ANALYTICS CALCULATION ENGINE (POWERS DASHBOARD KPIs & CHARTS)' : '', 1);
sEngine.merge('A1:F1');

sEngine.cellStr(2, 1, 'Program Pattern', 3);
sEngine.cellFormulaStr(2, 2, 'IF(Dashboard!C4="All Programs","*",Dashboard!C4)', '*', 12);
sEngine.cellStr(3, 1, 'Section Pattern', 3);
sEngine.cellFormulaStr(3, 2, 'IF(Dashboard!F4="All","*",Dashboard!F4)', '*', 12);
sEngine.cellStr(4, 1, 'Att. Threshold', 3);
sEngine.cellFormulaNum(4, 2, 'Dashboard!I4', 0.75, 14);

// KPI Summary Block (Rows 5..13)
sEngine.cellStr(5, 2, 'KPI Metric', 6);
sEngine.cellStr(5, 3, 'Filtered Value', 6);
sEngine.cellStr(6, 2, 'Total Students', 11);
sEngine.cellFormulaNum(6, 3, 'COUNTIFS(Student_Master!$D$2:$D$121,$B$2,Student_Master!$E$2:$E$121,$B$3)', summary.totalStudents, 13);
sEngine.cellStr(7, 2, 'Passed Students', 11);
sEngine.cellFormulaNum(7, 3, 'COUNTIFS(Student_Master!$D$2:$D$121,$B$2,Student_Master!$E$2:$E$121,$B$3,Student_Master!$W$2:$W$121,"Pass")', summary.passCount, 13);
sEngine.cellStr(8, 2, 'Overall Pass Rate %', 11);
sEngine.cellFormulaNum(8, 3, 'IF(C6=0,0,C7/C6)', summary.passRate / 100, 14);
sEngine.cellStr(9, 2, 'Average Marks %', 11);
sEngine.cellFormulaNum(9, 3, 'IFERROR(AVERAGEIFS(Student_Master!$O$2:$O$121,Student_Master!$D$2:$D$121,$B$2,Student_Master!$E$2:$E$121,$B$3),0)', summary.avgPercentage / 100, 14);
sEngine.cellStr(10, 2, 'Average Attendance %', 11);
sEngine.cellFormulaNum(10, 3, 'IFERROR(AVERAGEIFS(Student_Master!$U$2:$U$121,Student_Master!$D$2:$D$121,$B$2,Student_Master!$E$2:$E$121,$B$3),0)', summary.avgAttendance / 100, 14);
sEngine.cellStr(11, 2, 'Low Attendance Count', 11);
sEngine.cellFormulaNum(11, 3, 'COUNTIFS(Student_Master!$D$2:$D$121,$B$2,Student_Master!$E$2:$E$121,$B$3,Student_Master!$U$2:$U$121,"<"&$B$4)', summary.lowAttendanceCount, 13);
sEngine.cellStr(12, 2, 'Absent (AB) Student Cases', 11);
sEngine.cellFormulaNum(12, 3, 'COUNTIFS(Student_Master!$D$2:$D$121,$B$2,Student_Master!$E$2:$E$121,$B$3,Student_Master!$L$2:$L$121,">0")', summary.absentStudentsCount, 13);

// Grade Distribution (Rows 16..24) -> Chart 1
sEngine.cellStr(16, 2, 'Grade', 6);
sEngine.cellStr(16, 3, 'Student_Count', 6);
sEngine.cellStr(16, 4, 'Share_%', 6);
gradesOrder.forEach((g, idx) => {
  const r = 17 + idx;
  sEngine.cellStr(r, 2, g, 12);
  sEngine.cellFormulaNum(r, 3, `COUNTIFS(Student_Master!$D$2:$D$121,$B$2,Student_Master!$E$2:$E$121,$B$3,Student_Master!$P$2:$P$121,B${r})`, gradeCounts[idx], 13);
  sEngine.cellFormulaNum(r, 4, `IF($C$6=0,0,C${r}/$C$6)`, gradeCounts[idx] / summary.totalStudents, 14);
});

// Subject Performance (Rows 27..32) -> Chart 2
sEngine.cellStr(27, 2, 'Subject', 6);
sEngine.cellStr(27, 3, 'Avg_Marks', 6);
sEngine.cellStr(27, 4, 'Absent_Count', 6);
subjStats.forEach((sd, idx) => {
  const r = 28 + idx;
  sEngine.cellStr(r, 2, sd.name, 11);
  sEngine.cellFormulaNum(
    r, 3,
    `IFERROR(AVERAGEIFS(Student_Master!$${sd.col}$2:$${sd.col}$121,Student_Master!$D$2:$D$121,$B$2,Student_Master!$E$2:$E$121,$B$3),0)`,
    Number(sd.avg.toFixed(2)),
    15
  );
  sEngine.cellFormulaNum(
    r, 4,
    `COUNTIFS(Student_Master!$D$2:$D$121,$B$2,Student_Master!$E$2:$E$121,$B$3,Student_Master!$${sd.col}$2:$${sd.col}$121,"AB")`,
    sd.ab,
    13
  );
});

// Program Comparison (Rows 35..39) -> Chart 3
sEngine.cellStr(35, 2, 'Program', 6);
sEngine.cellStr(35, 3, 'Students', 6);
sEngine.cellStr(35, 4, 'Avg_Marks_%', 6);
sEngine.cellStr(35, 5, 'Avg_Attendance_%', 6);
sEngine.cellStr(35, 6, 'Pass_Rate_%', 6);
progStats.forEach((ps, idx) => {
  const r = 36 + idx;
  sEngine.cellStr(r, 2, ps.program, 11);
  sEngine.cellFormulaNum(r, 3, `COUNTIFS(Student_Master!$D$2:$D$121,B${r},Student_Master!$E$2:$E$121,$B$3)`, ps.count, 13);
  sEngine.cellFormulaNum(r, 4, `IFERROR(AVERAGEIFS(Student_Master!$O$2:$O$121,Student_Master!$D$2:$D$121,B${r},Student_Master!$E$2:$E$121,$B$3),0)`, Number(ps.avgM.toFixed(4)), 14);
  sEngine.cellFormulaNum(r, 5, `IFERROR(AVERAGEIFS(Student_Master!$U$2:$U$121,Student_Master!$D$2:$D$121,B${r},Student_Master!$E$2:$E$121,$B$3),0)`, Number(ps.avgA.toFixed(4)), 14);
  sEngine.cellFormulaNum(r, 6, `IF(C${r}=0,0,COUNTIFS(Student_Master!$D$2:$D$121,B${r},Student_Master!$E$2:$E$121,$B$3,Student_Master!$W$2:$W$121,"Pass")/C${r})`, Number(ps.passR.toFixed(4)), 14);
});

// Final Status Breakdown (Rows 42..46) -> Chart 4
sEngine.cellStr(42, 2, 'Final_Result', 6);
sEngine.cellStr(42, 3, 'Student_Count', 6);
sEngine.cellStr(42, 4, 'Share_%', 6);
statusOrder.forEach((st, idx) => {
  const r = 43 + idx;
  sEngine.cellStr(r, 2, st, 11);
  sEngine.cellFormulaNum(r, 3, `COUNTIFS(Student_Master!$D$2:$D$121,$B$2,Student_Master!$E$2:$E$121,$B$3,Student_Master!$W$2:$W$121,B${r})`, statusCounts[idx], 13);
  sEngine.cellFormulaNum(r, 4, `IF($C$6=0,0,C${r}/$C$6)`, statusCounts[idx] / summary.totalStudents, 14);
});

// Attendance Band Correlation (Rows 49..53)
sEngine.cellStr(49, 2, 'Attendance_Band', 6);
sEngine.cellStr(49, 3, 'Student_Count', 6);
sEngine.cellStr(49, 4, 'Avg_Marks_%', 6);
const bandFormulas = [
  ['>=0.9', '<=1'],
  ['>=0.8', '<0.9'],
  ['>=0.75', '<0.8'],
  ['>=0', '<0.75']
];
bandStats.forEach((bs, idx) => {
  const r = 50 + idx;
  const [f1, f2] = bandFormulas[idx];
  sEngine.cellStr(r, 2, bs.label, 11);
  sEngine.cellFormulaNum(r, 3, `COUNTIFS(Student_Master!$D$2:$D$121,$B$2,Student_Master!$E$2:$E$121,$B$3,Student_Master!$U$2:$U$121,"${f1}",Student_Master!$U$2:$U$121,"${f2}")`, bs.count, 13);
  sEngine.cellFormulaNum(r, 4, `IFERROR(AVERAGEIFS(Student_Master!$O$2:$O$121,Student_Master!$D$2:$D$121,$B$2,Student_Master!$E$2:$E$121,$B$3,Student_Master!$U$2:$U$121,"${f1}",Student_Master!$U$2:$U$121,"${f2}"),0)`, Number(bs.avgM.toFixed(4)), 14);
});

// ============================================================
// SHEET 7: Data_Quality_&_KPI_Docs
// ============================================================
const sDoc = new SheetBuilder(sst);
[28, 34, 48, 22].forEach((w, i) => sDoc.setColWidth(i + 1, w));
sDoc.setRowHeight(1, 28);
for (let c = 1; c <= 4; c++) sDoc.cellStr(1, c, c === 1 ? 'KPI DEFINITIONS, GRADING RULES & DATA QUALITY AUDIT REPORT' : '', 1);
sDoc.merge('A1:D1');

sDoc.cellStr(3, 1, '1. KPI & GRADING DEFINITIONS', 5);
sDoc.merge('A3:D3');
['Metric / Rule', 'Formula / Logic', 'Business Definition', 'Threshold / Scale'].forEach((h, i) => sDoc.cellStr(4, i + 1, h, 6));

const kpiDocs = [
  ['Total Marks', 'SUM(Math:Comm)', 'Sum of 5 subjects out of 500; text "AB" safely ignored by SUM()', 'Max 500'],
  ['Percentage', 'Total_Marks / 500', 'Overall percentage across 5 subjects', '0.0% - 100.0%'],
  ['Academic Grade', 'IF(Absent>0,"F (AB)", IF(Min<40,"F", ...))', 'A+ >=90%, A >=80%, B+ >=70%, B >=60%, C >=50%, D >=40%, F <40% or any subject <40', 'Subject pass >= 40'],
  ['Attendance %', 'Classes_Attended / Classes_Conducted', 'Ratio of attended sessions to total conducted (120 classes)', 'Threshold = 75.0%'],
  ['Final Result', 'Marks + Absent + Attendance Combined', 'Pass requires 0 AB, all subjects >=40, and Attendance >= Dashboard!$I$4', 'Pass / Detained / Fail'],
  ['Standard Rank', 'RANK(Total_Marks, $N$2:$N$121, 0)', 'Competition ranking where ties share identical rank (e.g., 1, 2, 2, 4)', 'Tie-aware']
];
kpiDocs.forEach((row, idx) => {
  const r = 5 + idx;
  sDoc.setRowHeight(r, 28);
  row.forEach((v, c) => sDoc.cellStr(r, c + 1, v, 28));
});

sDoc.cellStr(12, 1, '2. DATA QUALITY & CLEANING AUDIT LOG', 5);
sDoc.merge('A12:D12');
['Audit Check', 'Raw Dataset Observation', 'Cleaning Action Taken', 'Records Affected'].forEach((h, i) => sDoc.cellStr(13, i + 1, h, 6));

const dqRows = [
  ['Source Reconciliation', 'raw_student_marks.csv = 122 rows; raw_attendance.csv = 123 rows', 'Deduplicated on Student_ID + Semester before inner join', '120 clean students'],
  ['Duplicate Rows', '2 duplicate marks rows; 3 duplicate attendance rows', 'Removed exact duplicate records keeping first valid entry', '5 rows removed'],
  ['Whitespace & Casing', 'Mixed case programs (" b.tech cse ", "B.Tech ai&ds") and padded names', 'Applied TRIM() and standardized canonical program names', '3 records fixed'],
  ['Absent Marks Handling', 'Inconsistent tokens ("absent", "ab", "Absent", blank)', 'Standardized all absences to "AB"; formulas use COUNTIF & SUM', '9 cells / 5 students'],
  ['Date Standardization', 'Mixed DD/MM/YYYY, DD-Mon-YYYY, YYYY-MM-DD formats', 'Normalized all exam & attendance dates to ISO YYYY-MM-DD', '4 records fixed'],
  ['Attendance Below 75%', 'Students below 75% eligibility threshold (incl. 75.0% boundary test)', 'Flagged as Low Attendance / Detained and listed in Low_Attendance_List', `${summary.lowAttendanceCount} students`],
  ['Tie in Rank', 'Exact score ties at Rank 2 (468), Rank 6 (445), Rank 15 (420)', 'Verified RANK() and Tie_Flag across all tied records', '7 tied students']
];
dqRows.forEach((row, idx) => {
  const r = 14 + idx;
  sDoc.setRowHeight(r, 28);
  row.forEach((v, c) => sDoc.cellStr(r, c + 1, v, 28));
});

// ============================================================
// CHARTS XML (4 Native Excel Charts on Dashboard)
// ============================================================
function makeBarChartXml({ title, catFormula, cats, seriesList, isPct, yMax }) {
  const serXml = seriesList
    .map((ser, i) => {
      const catPts = cats.map((c, j) => `<c:pt idx="${j}"><c:v>${escXml(c)}</c:v></c:pt>`).join('');
      const valPts = ser.vals.map((v, j) => `<c:pt idx="${j}"><c:v>${v}</c:v></c:pt>`).join('');
      return `
      <c:ser>
        <c:idx val="${i}"/>
        <c:order val="${i}"/>
        <c:tx><c:v>${escXml(ser.name)}</c:v></c:tx>
        <c:spPr><a:solidFill><a:srgbClr val="${ser.color}"/></a:solidFill></c:spPr>
        <c:invertIfNegative val="0"/>
        <c:dLbls>
          <c:showLegendKey val="0"/>
          <c:showVal val="1"/>
          <c:showCatName val="0"/>
          <c:showSerName val="0"/>
          <c:showPercent val="0"/>
        </c:dLbls>
        <c:cat>
          <c:strRef>
            <c:f>${escXml(catFormula)}</c:f>
            <c:strCache><c:ptCount val="${cats.length}"/>${catPts}</c:strCache>
          </c:strRef>
        </c:cat>
        <c:val>
          <c:numRef>
            <c:f>${escXml(ser.valFormula)}</c:f>
            <c:numCache>
              <c:formatCode>${isPct ? '0.0%' : '0'}</c:formatCode>
              <c:ptCount val="${ser.vals.length}"/>${valPts}
            </c:numCache>
          </c:numRef>
        </c:val>
      </c:ser>`;
    })
    .join('');

  const scalingMax = yMax !== undefined ? `<c:max val="${yMax}"/>` : '';
  const numFmt = isPct ? '0%' : '0';

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <c:date1904 val="0"/>
  <c:lang val="en-US"/>
  <c:roundedCorners val="0"/>
  <c:chart>
    <c:title>
      <c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1100" b="1"><a:solidFill><a:srgbClr val="1B365D"/></a:solidFill></a:defRPr></a:pPr><a:r><a:rPr lang="en-US" sz="1100" b="1"><a:solidFill><a:srgbClr val="1B365D"/></a:solidFill></a:rPr><a:t>${escXml(title)}</a:t></a:r></a:p></c:rich></c:tx>
      <c:overlay val="0"/>
    </c:title>
    <c:autoTitleDeleted val="0"/>
    <c:plotArea>
      <c:layout/>
      <c:barChart>
        <c:barDir val="col"/>
        <c:grouping val="clustered"/>
        <c:varyColors val="0"/>
        ${serXml}
        <c:gapWidth val="80"/>
        <c:axId val="1001"/>
        <c:axId val="1002"/>
      </c:barChart>
      <c:catAx>
        <c:axId val="1001"/>
        <c:scaling><c:orientation val="minMax"/></c:scaling>
        <c:delete val="0"/>
        <c:axPos val="b"/>
        <c:tickLblPos val="nextTo"/>
        <c:crossAx val="1002"/>
        <c:crosses val="autoZero"/>
        <c:auto val="1"/>
        <c:lblAlgn val="ctr"/>
        <c:lblOffset val="100"/>
      </c:catAx>
      <c:valAx>
        <c:axId val="1002"/>
        <c:scaling><c:orientation val="minMax"/><c:min val="0"/>${scalingMax}</c:scaling>
        <c:delete val="0"/>
        <c:axPos val="l"/>
        <c:majorGridlines><c:spPr><a:ln><a:solidFill><a:srgbClr val="E2E8F0"/></a:solidFill></a:ln></c:spPr></c:majorGridlines>
        <c:numFmt formatCode="${numFmt}" sourceLinked="0"/>
        <c:tickLblPos val="nextTo"/>
        <c:crossAx val="1001"/>
        <c:crosses val="autoZero"/>
      </c:valAx>
    </c:plotArea>
    <c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend>
    <c:plotVisOnly val="1"/>
  </c:chart>
  <c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="CBD5E1"/></a:solidFill></a:ln></c:spPr>
</c:chartSpace>`;
}

function makeDoughnutChartXml({ title, catFormula, cats, valFormula, vals, colors }) {
  const dPts = colors
    .map((clr, idx) => `<c:dPt><c:idx val="${idx}"/><c:spPr><a:solidFill><a:srgbClr val="${clr}"/></a:solidFill></c:spPr></c:dPt>`)
    .join('');
  const catPts = cats.map((c, j) => `<c:pt idx="${j}"><c:v>${escXml(c)}</c:v></c:pt>`).join('');
  const valPts = vals.map((v, j) => `<c:pt idx="${j}"><c:v>${v}</c:v></c:pt>`).join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <c:date1904 val="0"/>
  <c:lang val="en-US"/>
  <c:roundedCorners val="0"/>
  <c:chart>
    <c:title>
      <c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1100" b="1"><a:solidFill><a:srgbClr val="1B365D"/></a:solidFill></a:defRPr></a:pPr><a:r><a:rPr lang="en-US" sz="1100" b="1"><a:solidFill><a:srgbClr val="1B365D"/></a:solidFill></a:rPr><a:t>${escXml(title)}</a:t></a:r></a:p></c:rich></c:tx>
      <c:overlay val="0"/>
    </c:title>
    <c:autoTitleDeleted val="0"/>
    <c:plotArea>
      <c:layout/>
      <c:doughnutChart>
        <c:varyColors val="1"/>
        <c:ser>
          <c:idx val="0"/>
          <c:order val="0"/>
          <c:tx><c:v>Students</c:v></c:tx>
          ${dPts}
          <c:dLbls>
            <c:showLegendKey val="0"/>
            <c:showVal val="1"/>
            <c:showCatName val="0"/>
            <c:showSerName val="0"/>
            <c:showPercent val="1"/>
          </c:dLbls>
          <c:cat>
            <c:strRef>
              <c:f>${escXml(catFormula)}</c:f>
              <c:strCache><c:ptCount val="${cats.length}"/>${catPts}</c:strCache>
            </c:strRef>
          </c:cat>
          <c:val>
            <c:numRef>
              <c:f>${escXml(valFormula)}</c:f>
              <c:numCache>
                <c:formatCode>0</c:formatCode>
                <c:ptCount val="${vals.length}"/>${valPts}
              </c:numCache>
            </c:numRef>
          </c:val>
        </c:ser>
        <c:firstSliceAng val="0"/>
        <c:holeSize val="52"/>
      </c:doughnutChart>
    </c:plotArea>
    <c:legend><c:legendPos val="r"/><c:overlay val="0"/></c:legend>
    <c:plotVisOnly val="1"/>
  </c:chart>
  <c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="CBD5E1"/></a:solidFill></a:ln></c:spPr>
</c:chartSpace>`;
}

const chart1Xml = makeBarChartXml({
  title: 'Grade Distribution (Student Count)',
  catFormula: 'Analytics_Engine!$B$17:$B$24',
  cats: gradesOrder,
  seriesList: [{
    name: 'Students',
    color: '1B365D',
    valFormula: 'Analytics_Engine!$C$17:$C$24',
    vals: gradeCounts
  }],
  isPct: false
});

const chart2Xml = makeBarChartXml({
  title: 'Subject-Wise Average Marks (Out of 100)',
  catFormula: 'Analytics_Engine!$B$28:$B$32',
  cats: subjStats.map(s => s.name),
  seriesList: [{
    name: 'Avg Marks',
    color: '0D9488',
    valFormula: 'Analytics_Engine!$C$28:$C$32',
    vals: subjStats.map(s => Number(s.avg.toFixed(1)))
  }],
  isPct: false,
  yMax: 100
});

const chart3Xml = makeBarChartXml({
  title: 'Program Comparison: Avg Marks % vs Attendance %',
  catFormula: 'Analytics_Engine!$B$36:$B$39',
  cats: progNames,
  seriesList: [
    {
      name: 'Avg Marks %',
      color: '2C5282',
      valFormula: 'Analytics_Engine!$D$36:$D$39',
      vals: progStats.map(p => Number(p.avgM.toFixed(4)))
    },
    {
      name: 'Avg Attendance %',
      color: '10B981',
      valFormula: 'Analytics_Engine!$E$36:$E$39',
      vals: progStats.map(p => Number(p.avgA.toFixed(4)))
    }
  ],
  isPct: true,
  yMax: 1
});

const chart4Xml = makeDoughnutChartXml({
  title: 'Final Student Result Breakdown',
  catFormula: 'Analytics_Engine!$B$43:$B$46',
  cats: statusOrder,
  valFormula: 'Analytics_Engine!$C$43:$C$46',
  vals: statusCounts,
  colors: ['10B981', 'F59E0B', 'EF4444', '991B1B']
});

// ============================================================
// ASSEMBLE OPENXML PACKAGE DIRECTORY & ZIP TO .XLSX
// ============================================================
const buildTmp = path.join(rootDir, 'output', '_xlsx_tmp');
fs.rmSync(buildTmp, { recursive: true, force: true });
const dirs = [
  '_rels',
  'xl/_rels',
  'xl/worksheets/_rels',
  'xl/tables',
  'xl/charts',
  'xl/drawings/_rels'
];
dirs.forEach(d => fs.mkdirSync(path.join(buildTmp, d), { recursive: true }));

const sheetsMeta = [
  { name: 'Dashboard', builder: sDash, rels: [{ id: 'rId1', type: 'drawing', target: '../drawings/drawing1.xml' }] },
  { name: 'Student_Master', builder: sMaster, rels: [{ id: 'rId1', type: 'table', target: '../tables/table1.xml' }] },
  { name: 'Low_Attendance_List', builder: sLow, rels: [{ id: 'rId1', type: 'table', target: '../tables/table2.xml' }] },
  { name: 'Toppers_And_Rankings', builder: sTop, rels: [] },
  { name: 'HandCheck_20_Students', builder: sHand, rels: [{ id: 'rId1', type: 'table', target: '../tables/table3.xml' }] },
  { name: 'Analytics_Engine', builder: sEngine, rels: [] },
  { name: 'Data_Quality_&_KPI_Docs', builder: sDoc, rels: [] }
];

// Write worksheets + worksheet rels
sheetsMeta.forEach((sh, idx) => {
  const num = idx + 1;
  fs.writeFileSync(path.join(buildTmp, 'xl', 'worksheets', `sheet${num}.xml`), sh.builder.toXml(sh.rels), 'utf8');
  if (sh.rels.length) {
    const relItems = sh.rels
      .map(r => {
        const typeUri = r.type === 'drawing'
          ? 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing'
          : 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/table';
        return `<Relationship Id="${r.id}" Type="${typeUri}" Target="${r.target}"/>`;
      })
      .join('');
    fs.writeFileSync(
      path.join(buildTmp, 'xl', 'worksheets', '_rels', `sheet${num}.xml.rels`),
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relItems}</Relationships>`,
      'utf8'
    );
  }
});

// Tables XML
function makeTableXml(id, name, ref, headers) {
  const cols = headers.map((h, i) => `<tableColumn id="${i + 1}" name="${escXml(h)}"/>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="${id}" name="${name}" displayName="${name}" ref="${ref}" totalsRowShown="0">
  <autoFilter ref="${ref}"/>
  <tableColumns count="${headers.length}">${cols}</tableColumns>
  <tableStyleInfo name="TableStyleMedium9" showFirstColumn="0" showLastColumn="0" showRowStripes="1" showColumnStripes="0"/>
</table>`;
}
fs.writeFileSync(path.join(buildTmp, 'xl', 'tables', 'table1.xml'), makeTableXml(1, 'tblStudents', 'A1:W121', masterHeaders), 'utf8');
fs.writeFileSync(path.join(buildTmp, 'xl', 'tables', 'table2.xml'), makeTableXml(2, 'tblLowAttendance', `A3:K${3 + lowAttStudents.length}`, lowListHeaders), 'utf8');
fs.writeFileSync(path.join(buildTmp, 'xl', 'tables', 'table3.xml'), makeTableXml(3, 'tblHandCheck', 'A4:P24', handHeaders), 'utf8');

// Charts + Drawing
fs.writeFileSync(path.join(buildTmp, 'xl', 'charts', 'chart1.xml'), chart1Xml, 'utf8');
fs.writeFileSync(path.join(buildTmp, 'xl', 'charts', 'chart2.xml'), chart2Xml, 'utf8');
fs.writeFileSync(path.join(buildTmp, 'xl', 'charts', 'chart3.xml'), chart3Xml, 'utf8');
fs.writeFileSync(path.join(buildTmp, 'xl', 'charts', 'chart4.xml'), chart4Xml, 'utf8');

function chartAnchor(fromCol, fromRow, toCol, toRow, rId, id, name) {
  return `<xdr:twoCellAnchor>
    <xdr:from><xdr:col>${fromCol}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${fromRow}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>
    <xdr:to><xdr:col>${toCol}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${toRow}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>
    <xdr:graphicFrame macro="">
      <xdr:nvGraphicFramePr><xdr:cNvPr id="${id}" name="${name}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>
      <xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>
      <a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="${rId}"/></a:graphicData></a:graphic>
    </xdr:graphicFrame>
    <xdr:clientData/>
  </xdr:twoCellAnchor>`;
}

const drawingXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  ${chartAnchor(1, 10, 7, 25, 'rId1', 2, 'ChartGradeDist')}
  ${chartAnchor(8, 10, 14, 25, 'rId2', 3, 'ChartSubjectAvg')}
  ${chartAnchor(1, 26, 7, 41, 'rId3', 4, 'ChartProgramComp')}
  ${chartAnchor(8, 26, 14, 41, 'rId5', 5, 'ChartResultStatus')}
</xdr:wsDr>`;
// Note: use rId4 for chart4! Fixing rId5 -> rId4
const drawingXmlFixed = drawingXml.replace('rId5', 'rId4');
fs.writeFileSync(path.join(buildTmp, 'xl', 'drawings', 'drawing1.xml'), drawingXmlFixed, 'utf8');

const drawingRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart3.xml"/>
  <Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart4.xml"/>
</Relationships>`;
fs.writeFileSync(path.join(buildTmp, 'xl', 'drawings', '_rels', 'drawing1.xml.rels'), drawingRelsXml, 'utf8');

// Styles, SharedStrings, Workbook
fs.writeFileSync(path.join(buildTmp, 'xl', 'styles.xml'), buildStylesXml(), 'utf8');
fs.writeFileSync(path.join(buildTmp, 'xl', 'sharedStrings.xml'), sst.toXml(), 'utf8');

const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${sheetsMeta.map((s, i) => `<sheet name="${escXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('\n    ')}
  </sheets>
  <calcPr calcId="191029" fullCalcOnLoad="1"/>
</workbook>`;
fs.writeFileSync(path.join(buildTmp, 'xl', 'workbook.xml'), workbookXml, 'utf8');

const wbRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheetsMeta.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('\n  ')}
  <Relationship Id="rId${sheetsMeta.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rId${sheetsMeta.length + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>
</Relationships>`;
fs.writeFileSync(path.join(buildTmp, 'xl', '_rels', 'workbook.xml.rels'), wbRelsXml, 'utf8');

const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;
fs.writeFileSync(path.join(buildTmp, '_rels', '.rels'), rootRelsXml, 'utf8');

const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>
  ${sheetsMeta.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('\n  ')}
  <Override PartName="/xl/tables/table1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/>
  <Override PartName="/xl/tables/table2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/>
  <Override PartName="/xl/tables/table3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/>
  <Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>
  <Override PartName="/xl/charts/chart1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>
  <Override PartName="/xl/charts/chart2.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>
  <Override PartName="/xl/charts/chart3.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>
  <Override PartName="/xl/charts/chart4.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>
</Types>`;
fs.writeFileSync(path.join(buildTmp, '[Content_Types].xml'), contentTypesXml, 'utf8');

const outXlsx = path.join(rootDir, 'output', 'Student_Performance_Attendance_Dashboard.xlsx');
if (fs.existsSync(outXlsx)) fs.unlinkSync(outXlsx);

// Zip using .NET ZipArchive via PowerShell with explicit forward slashes (strict OpenXML compliance)
const zipScript = `
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$base = '${buildTmp}'
$zip = [System.IO.Compression.ZipFile]::Open('${outXlsx}', [System.IO.Compression.ZipArchiveMode]::Create)
Get-ChildItem -Path $base -Recurse -File | ForEach-Object {
  $rel = $_.FullName.Substring($base.Length + 1).Replace('\\', '/')
  [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $rel, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
}
$zip.Dispose()
`;
const zipScriptPath = path.join(rootDir, 'output', '_zip_helper.ps1');
fs.writeFileSync(zipScriptPath, zipScript, 'utf8');
execSync(`powershell -NoProfile -ExecutionPolicy Bypass -File "${zipScriptPath}"`, { stdio: 'inherit' });
fs.unlinkSync(zipScriptPath);
fs.rmSync(buildTmp, { recursive: true, force: true });

console.log('Successfully generated:', outXlsx);
