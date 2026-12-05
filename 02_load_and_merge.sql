-- ============================================================================
-- 02_load_and_merge.sql
-- Deduplicates staging tables, normalizes text/absent tokens, and loads model
-- ============================================================================

-- 1. Load distinct canonical Programs
MERGE INTO DIM_PROGRAM tgt
USING (
    SELECT DISTINCT
        CASE LOWER(TRIM(m.PROGRAM))
            WHEN 'b.tech cse'   THEN 'B.Tech CSE'
            WHEN 'b.tech ai&ds' THEN 'B.Tech AI&DS'
            WHEN 'b.tech ece'   THEN 'B.Tech ECE'
            WHEN 'b.tech me'    THEN 'B.Tech ME'
            ELSE TRIM(m.PROGRAM)
        END AS PROGRAM_NAME,
        TRIM(a.ADVISOR) AS ADVISOR_NAME
    FROM STG_STUDENT_MARKS m
    JOIN STG_ATTENDANCE a
      ON TRIM(m.STUDENT_ID) = TRIM(a.STUDENT_ID)
     AND TRIM(m.SEMESTER)   = TRIM(a.SEMESTER)
) src
ON (tgt.PROGRAM_NAME = src.PROGRAM_NAME)
WHEN NOT MATCHED THEN
    INSERT (PROGRAM_NAME, ADVISOR_NAME)
    VALUES (src.PROGRAM_NAME, src.ADVISOR_NAME);

-- 2. Deduplicate and load DIM_STUDENT
MERGE INTO DIM_STUDENT tgt
USING (
    SELECT STUDENT_ID, STUDENT_NAME, GENDER, PROGRAM_ID, SECTION
    FROM (
        SELECT
            TRIM(m.STUDENT_ID)   AS STUDENT_ID,
            TRIM(m.STUDENT_NAME) AS STUDENT_NAME,
            TRIM(m.GENDER)       AS GENDER,
            p.PROGRAM_ID,
            TRIM(m.SECTION)      AS SECTION,
            ROW_NUMBER() OVER (PARTITION BY TRIM(m.STUDENT_ID) ORDER BY m.ROWID) AS RN
        FROM STG_STUDENT_MARKS m
        JOIN DIM_PROGRAM p
          ON p.PROGRAM_NAME = CASE LOWER(TRIM(m.PROGRAM))
                                  WHEN 'b.tech cse'   THEN 'B.Tech CSE'
                                  WHEN 'b.tech ai&ds' THEN 'B.Tech AI&DS'
                                  WHEN 'b.tech ece'   THEN 'B.Tech ECE'
                                  WHEN 'b.tech me'    THEN 'B.Tech ME'
                                  ELSE TRIM(m.PROGRAM)
                              END
    )
    WHERE RN = 1
) src
ON (tgt.STUDENT_ID = src.STUDENT_ID)
WHEN NOT MATCHED THEN
    INSERT (STUDENT_ID, STUDENT_NAME, GENDER, PROGRAM_ID, SECTION)
    VALUES (src.STUDENT_ID, src.STUDENT_NAME, src.GENDER, src.PROGRAM_ID, src.SECTION);

-- 3. Merge cleaned marks & attendance into FACT_STUDENT_PERFORMANCE
--    Non-numeric / AB / absent / blank marks become NULL (representing Absent)
MERGE INTO FACT_STUDENT_PERFORMANCE tgt
USING (
    WITH DEDUP_MARKS AS (
        SELECT
            TRIM(STUDENT_ID) AS STUDENT_ID,
            TRIM(SEMESTER)   AS SEMESTER,
            CASE WHEN REGEXP_LIKE(TRIM(MATH_RAW),  '^\d+$') THEN TO_NUMBER(TRIM(MATH_RAW))  END AS MATH_MARKS,
            CASE WHEN REGEXP_LIKE(TRIM(CORE1_RAW), '^\d+$') THEN TO_NUMBER(TRIM(CORE1_RAW)) END AS CORE1_MARKS,
            CASE WHEN REGEXP_LIKE(TRIM(CORE2_RAW), '^\d+$') THEN TO_NUMBER(TRIM(CORE2_RAW)) END AS CORE2_MARKS,
            CASE WHEN REGEXP_LIKE(TRIM(CORE3_RAW), '^\d+$') THEN TO_NUMBER(TRIM(CORE3_RAW)) END AS CORE3_MARKS,
            CASE WHEN REGEXP_LIKE(TRIM(COMM_RAW),  '^\d+$') THEN TO_NUMBER(TRIM(COMM_RAW))  END AS COMM_MARKS,
            ROW_NUMBER() OVER (PARTITION BY TRIM(STUDENT_ID), TRIM(SEMESTER) ORDER BY ROWID) AS RN
        FROM STG_STUDENT_MARKS
    ),
    DEDUP_ATT AS (
        SELECT
            TRIM(STUDENT_ID) AS STUDENT_ID,
            TRIM(SEMESTER)   AS SEMESTER,
            CLASSES_CONDUCTED,
            CLASSES_ATTENDED,
            ROW_NUMBER() OVER (PARTITION BY TRIM(STUDENT_ID), TRIM(SEMESTER) ORDER BY ROWID) AS RN
        FROM STG_ATTENDANCE
    )
    SELECT
        m.STUDENT_ID, m.SEMESTER,
        m.MATH_MARKS, m.CORE1_MARKS, m.CORE2_MARKS, m.CORE3_MARKS, m.COMM_MARKS,
        a.CLASSES_CONDUCTED, a.CLASSES_ATTENDED
    FROM DEDUP_MARKS m
    JOIN DEDUP_ATT a
      ON m.STUDENT_ID = a.STUDENT_ID
     AND m.SEMESTER   = a.SEMESTER
    WHERE m.RN = 1 AND a.RN = 1
) src
ON (tgt.STUDENT_ID = src.STUDENT_ID AND tgt.SEMESTER = src.SEMESTER)
WHEN MATCHED THEN UPDATE SET
    tgt.MATH_MARKS = src.MATH_MARKS,
    tgt.CORE1_MARKS = src.CORE1_MARKS,
    tgt.CORE2_MARKS = src.CORE2_MARKS,
    tgt.CORE3_MARKS = src.CORE3_MARKS,
    tgt.COMM_MARKS  = src.COMM_MARKS,
    tgt.CLASSES_CONDUCTED = src.CLASSES_CONDUCTED,
    tgt.CLASSES_ATTENDED  = src.CLASSES_ATTENDED
WHEN NOT MATCHED THEN INSERT (
    STUDENT_ID, SEMESTER, MATH_MARKS, CORE1_MARKS, CORE2_MARKS, CORE3_MARKS, COMM_MARKS,
    CLASSES_CONDUCTED, CLASSES_ATTENDED
) VALUES (
    src.STUDENT_ID, src.SEMESTER, src.MATH_MARKS, src.CORE1_MARKS, src.CORE2_MARKS, src.CORE3_MARKS, src.COMM_MARKS,
    src.CLASSES_CONDUCTED, src.CLASSES_ATTENDED
);

COMMIT;
