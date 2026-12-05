// ============================================================================
// Power Query M Script for Power BI Desktop
// Cleans & merges raw_student_marks.csv and raw_attendance.csv
// ============================================================================
let
    RawMarks = Csv.Document(File.Contents("data/raw_student_marks.csv"), [Delimiter=",", Encoding=65001, QuoteStyle=QuoteStyle.Csv]),
    MarksHeaders = Table.PromoteHeaders(RawMarks, [PromoteAllScalars=true]),
    TrimmedMarks = Table.TransformColumns(MarksHeaders, {
        {"Student_ID", Text.Trim, type text},
        {"Student_Name", Text.Trim, type text},
        {"Program", each
            let p = Text.Lower(Text.Trim(_)) in
            if p = "b.tech cse" then "B.Tech CSE"
            else if p = "b.tech ai&ds" then "B.Tech AI&DS"
            else if p = "b.tech ece" then "B.Tech ECE"
            else if p = "b.tech me" then "B.Tech ME"
            else Text.Trim(_), type text}
    }),
    DedupMarks = Table.Distinct(TrimmedMarks, {"Student_ID", "Semester"}),

    RawAtt = Csv.Document(File.Contents("data/raw_attendance.csv"), [Delimiter=",", Encoding=65001, QuoteStyle=QuoteStyle.Csv]),
    AttHeaders = Table.PromoteHeaders(RawAtt, [PromoteAllScalars=true]),
    DedupAtt = Table.Distinct(AttHeaders, {"Student_ID", "Semester"}),

    Merged = Table.NestedJoin(DedupMarks, {"Student_ID", "Semester"}, DedupAtt, {"Student_ID", "Semester"}, "Att", JoinKind.Inner),
    Expanded = Table.ExpandTableColumn(Merged, "Att", {"Classes_Conducted", "Classes_Attended", "Advisor"}),
    Typed = Table.TransformColumnTypes(Expanded, {{"Classes_Conducted", Int64.Type}, {"Classes_Attended", Int64.Type}})
in
    Typed
