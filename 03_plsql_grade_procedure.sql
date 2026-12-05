-- ============================================================================
-- 03_plsql_grade_procedure.sql
-- PL/SQL Grade & Eligibility Procedure (Project 12 Core Requirement)
-- Handles: Absent marks (NULL), Subject-level fail (<40), Attendance (<75%),
--          and Tie-aware Ranking (RANK and DENSE_RANK)
-- ============================================================================

CREATE OR REPLACE PROCEDURE SP_EVALUATE_STUDENT_GRADES (
    p_att_threshold IN NUMBER DEFAULT 75.0
) AS
    v_absent_cnt    NUMBER;
    v_min_mark      NUMBER;
    v_total         NUMBER;
    v_pct           NUMBER(5,2);
    v_att_pct       NUMBER(5,2);
    v_grade         VARCHAR2(10);
    v_att_status    VARCHAR2(20);
    v_final_result  VARCHAR2(30);
BEGIN
    FOR rec IN (
        SELECT
            PERF_ID, MATH_MARKS, CORE1_MARKS, CORE2_MARKS, CORE3_MARKS, COMM_MARKS,
            CLASSES_CONDUCTED, CLASSES_ATTENDED
        FROM FACT_STUDENT_PERFORMANCE
        FOR UPDATE
    ) LOOP
        -- 1. Count Absent Subjects (NULL marks)
        v_absent_cnt :=
              CASE WHEN rec.MATH_MARKS  IS NULL THEN 1 ELSE 0 END
            + CASE WHEN rec.CORE1_MARKS IS NULL THEN 1 ELSE 0 END
            + CASE WHEN rec.CORE2_MARKS IS NULL THEN 1 ELSE 0 END
            + CASE WHEN rec.CORE3_MARKS IS NULL THEN 1 ELSE 0 END
            + CASE WHEN rec.COMM_MARKS  IS NULL THEN 1 ELSE 0 END;

        -- 2. Minimum subject mark (0 if any subject is absent)
        IF v_absent_cnt > 0 THEN
            v_min_mark := 0;
        ELSE
            v_min_mark := LEAST(
                rec.MATH_MARKS, rec.CORE1_MARKS, rec.CORE2_MARKS,
                rec.CORE3_MARKS, rec.COMM_MARKS
            );
        END IF;

        -- 3. Total and Percentage (out of 500)
        v_total := NVL(rec.MATH_MARKS, 0) + NVL(rec.CORE1_MARKS, 0)
                 + NVL(rec.CORE2_MARKS, 0) + NVL(rec.CORE3_MARKS, 0)
                 + NVL(rec.COMM_MARKS, 0);
        v_pct   := ROUND((v_total / 500) * 100, 2);

        -- 4. Academic Grade Assignment
        IF v_absent_cnt > 0 THEN
            v_grade := 'F (AB)';
        ELSIF v_min_mark < 40 THEN
            v_grade := 'F';
        ELSIF v_pct >= 90 THEN
            v_grade := 'A+';
        ELSIF v_pct >= 80 THEN
            v_grade := 'A';
        ELSIF v_pct >= 70 THEN
            v_grade := 'B+';
        ELSIF v_pct >= 60 THEN
            v_grade := 'B';
        ELSIF v_pct >= 50 THEN
            v_grade := 'C';
        ELSIF v_pct >= 40 THEN
            v_grade := 'D';
        ELSE
            v_grade := 'F';
        END IF;

        -- 5. Attendance Eligibility
        v_att_pct := ROUND((rec.CLASSES_ATTENDED / NULLIF(rec.CLASSES_CONDUCTED, 0)) * 100, 2);
        IF v_att_pct >= p_att_threshold THEN
            v_att_status := 'Eligible';
        ELSE
            v_att_status := 'Low Attendance';
        END IF;

        -- 6. Final Combined Result
        IF v_absent_cnt > 0 THEN
            v_final_result := 'Fail (Absent)';
        ELSIF v_min_mark < 40 OR v_pct < 40 THEN
            v_final_result := 'Fail (Marks)';
        ELSIF v_att_pct < p_att_threshold THEN
            v_final_result := 'Detained (Low Att.)';
        ELSE
            v_final_result := 'Pass';
        END IF;

        UPDATE FACT_STUDENT_PERFORMANCE
        SET ABSENT_SUBJECTS   = v_absent_cnt,
            MIN_SUBJECT_MARK  = v_min_mark,
            TOTAL_MARKS       = v_total,
            PERCENTAGE        = v_pct,
            ACADEMIC_GRADE    = v_grade,
            ATTENDANCE_PCT    = v_att_pct,
            ATTENDANCE_STATUS = v_att_status,
            FINAL_RESULT      = v_final_result
        WHERE PERF_ID = rec.PERF_ID;
    END LOOP;

    -- 7. Compute Tie-Aware Standard Rank and Dense Rank across cohort
    MERGE INTO FACT_STUDENT_PERFORMANCE tgt
    USING (
        SELECT
            PERF_ID,
            RANK() OVER (PARTITION BY SEMESTER ORDER BY TOTAL_MARKS DESC)       AS STD_RNK,
            DENSE_RANK() OVER (PARTITION BY SEMESTER ORDER BY TOTAL_MARKS DESC) AS DNS_RNK
        FROM FACT_STUDENT_PERFORMANCE
    ) rnk
    ON (tgt.PERF_ID = rnk.PERF_ID)
    WHEN MATCHED THEN UPDATE SET
        tgt.STANDARD_RANK = rnk.STD_RNK,
        tgt.DENSE_RANK    = rnk.DNS_RNK;

    COMMIT;
END SP_EVALUATE_STUDENT_GRADES;
/

-- Execute procedure with default 75% attendance threshold
BEGIN
    SP_EVALUATE_STUDENT_GRADES(75.0);
END;
/
