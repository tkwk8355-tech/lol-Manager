/* =====================================================================
   view_req_cctv : request x CCTV, 1 row per request
   view_tb_code       : code tables (REQ_REASON, CCTV_TYPE, REQ_TYPE, REQ_STATUS, VMS_TYPE)
   DB : cctvcmsus (MariaDB 10.0)
   ASCII-only file (no Korean) to avoid encoding problems
   ===================================================================== */
USE `cctvcmsus`;

DROP VIEW IF EXISTS `view_req_cctv_link`;   /* old name, if created before */
DROP VIEW IF EXISTS `view_req_cctv`;

CREATE ALGORITHM=UNDEFINED SQL SECURITY DEFINER VIEW `view_req_cctv` AS
SELECT
    /* 1. request id */
      tr.REQ_SEQ                                        AS REQ_SEQ
    , tr.REQ_ID                                         AS REQ_ID
    , tr.PARENT_REQ_ID                                  AS PARENT_REQ_ID

    /* 2. request type (2: export, 6: view) */
    , tr.REQ_TYPE                                       AS REQ_TYPE
    , typ.CODE_NAME                                     AS REQ_TYPE_NM

    /* 3. case no (official document no, free text) */
    , tr.OFFICIAL_DOC_NO                                AS CASE_NO
    , tr.OFFICIAL_USER_GROUP                            AS DOC_ORG
    , tr.OFFICIAL_USER_DEPT                             AS DOC_DEPT

    /* 4. request reason (12 codes) */
    , tr.REQ_REASON                                     AS REQ_REASON
    , rsn.CODE_NAME                                     AS REQ_REASON_NM
    , tr.REQ_REASON_DETAIL                              AS REQ_REASON_DETAIL

    /* 5. status (original code, 04 = approved = exported) */
    , tr.REQ_STATUS                                     AS REQ_STATUS
    , sts.CODE_NAME                                     AS REQ_STATUS_NM
    , tr.DEL_YN                                         AS DEL_YN

    /* 6. request / permit datetime */
    , tr.REG_DATE                                       AS REQ_DATE
    , STR_TO_DATE(tr.PERMIT_DATE, '%Y-%m-%d %H:%i:%s')  AS PERMIT_DATE

    /* 7. video range */
    , tr.REQ_START_DATE                                 AS VIDEO_START_DATE
    , tr.REQ_END_DATE                                   AS VIDEO_END_DATE

    /* 8. CCTV id / name (fallback to 2019 backup table for deleted CCTV) */
    , tr.CCTV_ID                                        AS CCTV_SEQ
    , COALESCE(tc.CCTV_VMS_ID, tc_old.CCTV_VMS_ID)      AS CCTV_VMS_ID
    , COALESCE(tc.CAMERA_ID,   tc_old.CAMERA_ID)        AS CAMERA_ID
    , COALESCE(tc.CCTV_NM,     tc_old.CCTV_NM)          AS CCTV_NM
    , COALESCE(tc.VMS_TYPE, 'DANUSYS')                  AS VMS_TYPE
    , vms.CODE_NAME                                     AS VMS_TYPE_NM
    , COALESCE(tc.CCTV_AREA3,  tc_old.CCTV_AREA3, tr.CCTV_AREA3) AS CCTV_AREA3

    /* 9. CCTV lat / lon */
    , COALESCE(tc.CORD_LAT,    tc_old.CORD_LAT)         AS CORD_LAT
    , COALESCE(tc.CORD_LON,    tc_old.CORD_LON)         AS CORD_LON
    , CASE WHEN tc.CCTV_SEQ IS NOT NULL     THEN 'Y'   /* matched */
           WHEN tc_old.CCTV_SEQ IS NOT NULL THEN 'O'   /* deleted CCTV, 2019 backup */
           ELSE 'N' END                                 AS CCTV_MATCH_YN

    /* 10. last change datetime (max of related dates; UPD_DATE alone is not reliable) */
    , GREATEST(
          COALESCE(tr.REG_DATE,    '1900-01-01')
        , COALESCE(tr.UPD_DATE,    '1900-01-01')
        , COALESCE(STR_TO_DATE(tr.PERMIT_DATE, '%Y-%m-%d %H:%i:%s'), '1900-01-01')
        , COALESCE(tr.RESULT_DATE, '1900-01-01')
        , COALESCE(tr.DEL_DATE,    '1900-01-01')
        , COALESCE(tc.UPD_DATE,    '1900-01-01')
        , COALESCE((SELECT MAX(d.DOWNLOAD_DATE) FROM tb_content_down_hist d
                     WHERE d.REQ_ID = tr.REQ_ID), '1900-01-01')
      )                                                 AS LAST_CHG_DATE

FROM tb_request tr
LEFT JOIN tb_cctv          tc     ON tc.CCTV_SEQ     = tr.CCTV_ID
LEFT JOIN tb_cctv_20190507 tc_old ON tc_old.CCTV_SEQ = tr.CCTV_ID
                                  AND tc.CCTV_SEQ IS NULL
LEFT JOIN tb_code          rsn    ON rsn.PARENT_ID   = 'REQ_REASON'
                                  AND rsn.CODE_ID    = tr.REQ_REASON
LEFT JOIN tb_code          typ    ON typ.PARENT_ID   = 'REQ_TYPE'
                                  AND typ.CODE_ID    = tr.REQ_TYPE
LEFT JOIN tb_code          vms    ON vms.PARENT_ID   = 'VMS_TYPE'
                                  AND vms.CODE_ID    = COALESCE(tc.VMS_TYPE, 'DANUSYS')
LEFT JOIN tb_code          sts    ON sts.PARENT_ID   = 'REQ_STATUS'
                                  AND sts.CODE_ID    = tr.REQ_STATUS;


/* code table view : existing REQ_REASON, CCTV_TYPE + REQ_TYPE, REQ_STATUS, VMS_TYPE */
DROP VIEW IF EXISTS `view_tb_code`;

CREATE ALGORITHM=UNDEFINED SQL SECURITY DEFINER VIEW `view_tb_code` AS
SELECT * FROM tb_code
WHERE PARENT_ID IN ('REQ_REASON', 'CCTV_TYPE', 'REQ_TYPE', 'REQ_STATUS', 'VMS_TYPE');


/* =====================================================================
   read-only account : can see only the two views above
   - '%' = any host. Restrict to the partner server IP if possible, e.g. 'innodep'@'10.0.0.5'
   - MariaDB 10.0 has no CREATE USER IF NOT EXISTS; on re-run, skip CREATE USER
   ===================================================================== */
CREATE USER 'innodep'@'%' IDENTIFIED BY 'Xhdgkqrhkswp1!';

GRANT SELECT ON `cctvcmsus`.`view_req_cctv` TO 'innodep'@'%';
GRANT SELECT ON `cctvcmsus`.`view_tb_code`  TO 'innodep'@'%';

FLUSH PRIVILEGES;


/* check
   SELECT COUNT(*) FROM view_req_cctv;            -- 20749 as of 2026-12-01
   SELECT * FROM view_req_cctv ORDER BY REQ_SEQ DESC LIMIT 10;
*/

/* check account
   SHOW GRANTS FOR 'innodep'@'%';
*/
