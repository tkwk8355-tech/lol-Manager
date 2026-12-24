// =============================================================
// MariaDB(MySQL 프로토콜) 연결 + 스키마 관리 (서버 전용)
// 로컬에 이미 떠 있는 MariaDB를 사용한다. 접속 정보는 .env.local의
// DB_HOST / DB_PORT / DB_USER / DB_PASSWORD / DB_NAME 을 사용한다.
//
// 기존에는 better-sqlite3로 프로젝트 폴더 안의 파일(data/lolclient.db)에
// 데이터를 저장했는데, 그 파일이 실수로 삭제되면 데이터가 통째로 사라지는
// 문제가 있었다. 이제는 별도로 관리되는 MariaDB 서버에 저장하므로 이 앱의
// 파일을 지워도 데이터는 안전하다.
// =============================================================

import mysql from "mysql2/promise";
import { soloTierToNewMemberMmr } from "./scrim";
import { hashPassword } from "@/lib/auth";
import { LIAR_WORDS } from "@/lib/liarShared";
import { LIAR_EXTRA_TOPICS } from "@/lib/liarTopicSeed";
import { CATALOG_MAP, ROOM_SIZE, availableCount, growRoomItems, isFurniture, type Placement } from "@/lib/roomShared";

const globalForDb = globalThis as unknown as { _pool?: mysql.Pool };

export function getPool(): mysql.Pool {
  if (!globalForDb._pool) {
    globalForDb._pool = mysql.createPool({
      host: process.env.DB_HOST || "127.0.0.1",
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_NAME,
      waitForConnections: true,
      connectionLimit: 10,
      dateStrings: true, // DATETIME 컬럼을 JS Date 대신 문자열로 받는다 (기존 코드와 호환).
    });
  }
  return globalForDb._pool;
}

let schemaReady: Promise<void> | null = null;

// 스키마가 아직 없으면 만든다. 여러 요청이 동시에 들어와도 한 번만 실행되도록
// 진행 중인 Promise를 캐시해 둔다.
export function ensureSchema(): Promise<void> {
  if (!schemaReady) {
    // 실패한 Promise를 계속 캐시하면 DB가 복구돼도 재시작 전까지 모든 요청이 실패하므로,
    // 실패 시에는 캐시를 비워 다음 요청에서 다시 시도하게 한다.
    schemaReady = createSchema().catch((err) => {
      schemaReady = null;
      throw err;
    });
  }
  return schemaReady;
}

async function createSchema(): Promise<void> {
  const pool = getPool();

  await pool.query(`
    CREATE TABLE IF NOT EXISTS members (
      id         INT AUTO_INCREMENT PRIMARY KEY,
      nickname   VARCHAR(100) NOT NULL,
      memo       VARCHAR(255),
      birth_year INT,
      main_line  VARCHAR(10),
      sub_line   VARCHAR(10),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  // 클랜원 이름 중복 방지(회원가입 시 이름으로 본인을 찾아 연동하므로 중복이 있으면 안 된다).
  // 기존 데이터에 이미 중복된 이름이 있으면 제약 추가가 실패할 수 있으니, 실패해도 앱 시작은 막지 않는다
  // (그 경우 API 레벨의 중복 체크만으로 새로운 중복은 계속 막힌다).
  const [nickIdxRows] = await pool.query(
    `SELECT COUNT(*) AS c FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'members' AND INDEX_NAME = 'uniq_member_nickname'`
  ) as any[];
  if (nickIdxRows[0].c === 0) {
    try {
      await pool.query(`ALTER TABLE members ADD UNIQUE KEY uniq_member_nickname (nickname)`);
    } catch (e) {
      console.warn("[db] members.nickname UNIQUE 제약 추가 실패(기존 중복 데이터가 있을 수 있음):", e);
    }
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS accounts (
      id               INT AUTO_INCREMENT PRIMARY KEY,
      member_id        INT NOT NULL,
      game_name        VARCHAR(100) NOT NULL,
      tag_line         VARCHAR(50) NOT NULL,
      puuid            VARCHAR(120),
      is_main          TINYINT NOT NULL DEFAULT 0,
      last_match_id    VARCHAR(60),
      last_played_at   DATETIME NULL,
      games_2w         INT NOT NULL DEFAULT 0,
      ranked_games_2w  INT NOT NULL DEFAULT 0,
      last_synced_at   DATETIME NULL,
      games_total      INT NOT NULL DEFAULT 0,
      solo_tier        VARCHAR(20),
      solo_rank        VARCHAR(10),
      solo_lp          INT NOT NULL DEFAULT 0,
      created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_riot_id (game_name, tag_line),
      CONSTRAINT fk_accounts_member FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS scrim_matches (
      id            INT AUTO_INCREMENT PRIMARY KEY,
      mode          VARCHAR(20) NOT NULL,
      status        VARCHAR(20) NOT NULL DEFAULT 'pending',
      winner_team   INT NOT NULL DEFAULT 0,
      note          VARCHAR(255),
      played_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      riot_match_id VARCHAR(30) NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  // Riot 전적에서 자동 동기화한 경기는 원본 매치 ID를 저장해 같은 경기가 중복으로 들어오지 않게 한다.
  // (수동으로 입력한 경기는 riot_match_id가 NULL이라 겹치지 않는다.)
  await pool.query(`ALTER TABLE scrim_matches ADD COLUMN IF NOT EXISTS riot_match_id VARCHAR(30) NULL`);
  // 경기 시간(초). Riot 자동 동기화 경기만 채워진다 (수동 입력 경기는 0). 분당 딜량(DPM)/분당 CS 계산용.
  await pool.query(`ALTER TABLE scrim_matches ADD COLUMN IF NOT EXISTS game_duration INT NOT NULL DEFAULT 0`);
  const [riotIdxRows] = await pool.query(
    `SELECT COUNT(*) AS c FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'scrim_matches' AND INDEX_NAME = 'uniq_riot_match_id'`
  ) as any[];
  if (riotIdxRows[0].c === 0) {
    await pool.query(`ALTER TABLE scrim_matches ADD UNIQUE KEY uniq_riot_match_id (riot_match_id)`);
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS scrim_participants (
      id        INT AUTO_INCREMENT PRIMARY KEY,
      match_id  INT NOT NULL,
      member_id INT NOT NULL,
      team      INT NOT NULL,
      line      VARCHAR(10),
      champion  VARCHAR(50),
      kills     INT NOT NULL DEFAULT 0,
      deaths    INT NOT NULL DEFAULT 0,
      assists   INT NOT NULL DEFAULT 0,
      damage    INT NOT NULL DEFAULT 0,
      item0     INT NOT NULL DEFAULT 0,
      item1     INT NOT NULL DEFAULT 0,
      item2     INT NOT NULL DEFAULT 0,
      item3     INT NOT NULL DEFAULT 0,
      item4     INT NOT NULL DEFAULT 0,
      item5     INT NOT NULL DEFAULT 0,
      item6     INT NOT NULL DEFAULT 0,
      CONSTRAINT fk_participants_match FOREIGN KEY (match_id) REFERENCES scrim_matches(id) ON DELETE CASCADE,
      CONSTRAINT fk_participants_member FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await pool.query(`ALTER TABLE scrim_participants ADD COLUMN IF NOT EXISTS damage INT NOT NULL DEFAULT 0`);
  await pool.query(`ALTER TABLE scrim_participants ADD COLUMN IF NOT EXISTS vision_score INT NOT NULL DEFAULT 0`);
  await pool.query(`ALTER TABLE scrim_participants ADD COLUMN IF NOT EXISTS cs INT NOT NULL DEFAULT 0`);
  await pool.query(`ALTER TABLE scrim_participants ADD COLUMN IF NOT EXISTS is_mvp TINYINT NOT NULL DEFAULT 0`);
  for (const col of ["item0", "item1", "item2", "item3", "item4", "item5", "item6"]) {
    await pool.query(`ALTER TABLE scrim_participants ADD COLUMN IF NOT EXISTS ${col} INT NOT NULL DEFAULT 0`);
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS played_with (
      id             INT AUTO_INCREMENT PRIMARY KEY,
      member_id      INT NOT NULL,
      with_member_id INT NOT NULL,
      match_id       VARCHAR(60) NOT NULL,
      win            TINYINT NOT NULL DEFAULT 0,
      created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_played_with (member_id, with_member_id, match_id),
      CONSTRAINT fk_pw_member FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE,
      CONSTRAINT fk_pw_with_member FOREIGN KEY (with_member_id) REFERENCES members(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS champions (
      id      INT AUTO_INCREMENT PRIMARY KEY,
      name_ko VARCHAR(50) NOT NULL,
      name_en VARCHAR(50) NOT NULL,
      UNIQUE KEY uniq_name_en (name_en)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id         INT AUTO_INCREMENT PRIMARY KEY,
      username   VARCHAR(50) NOT NULL UNIQUE,
      password   VARCHAR(255) NOT NULL,
      nickname   VARCHAR(100) NOT NULL,
      role       VARCHAR(20) NOT NULL DEFAULT 'member',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  // 로그인 계정과 클랜원(members)을 1:1로 연동하는 컬럼.
  // 클랜원 한 명당 로그인 계정 한 개만 연동되도록 UNIQUE로 강제한다.
  // 이 계정으로 파티를 만들면 클랜원의 "본계정 롤 ID"가 참가자 표시 이름으로 쓰인다.
  // 클랜원이 삭제되면 연동된 로그인 계정도 함께 삭제되어야 하므로 ON DELETE CASCADE를 쓴다.
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS member_id INT NULL UNIQUE`);
  const [fkRows] = await pool.query(
    `SELECT rc.DELETE_RULE FROM information_schema.REFERENTIAL_CONSTRAINTS rc
     WHERE rc.CONSTRAINT_SCHEMA = DATABASE() AND rc.TABLE_NAME = 'users' AND rc.CONSTRAINT_NAME = 'fk_users_member'`
  ) as any[];
  if (fkRows.length === 0) {
    await pool.query(
      `ALTER TABLE users ADD CONSTRAINT fk_users_member FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE`
    );
  } else if (fkRows[0].DELETE_RULE !== "CASCADE") {
    // 예전에 ON DELETE SET NULL로 만들어진 제약이 있으면 CASCADE로 교체한다.
    await pool.query(`ALTER TABLE users DROP FOREIGN KEY fk_users_member`);
    await pool.query(
      `ALTER TABLE users ADD CONSTRAINT fk_users_member FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE`
    );
  }

  // 파티 생성(롤 협곡/칼바람 같이 할 사람 모집) 기능용 테이블.
  // 방장/참가자는 로그인 계정(users.id) 기준으로 기록한다.
  // start_at: 시작 예정 시각(선택). 방장이 나가도 파티 자체는 삭제되지 않으며,
  // 방장이 명시적으로 삭제(DELETE /api/party)해야 없어진다.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS parties (
      id             INT AUTO_INCREMENT PRIMARY KEY,
      mode           VARCHAR(20) NOT NULL,
      max_size       INT NOT NULL DEFAULT 5,
      status         VARCHAR(20) NOT NULL DEFAULT 'open',
      host_user_id   INT NOT NULL,
      host_nickname  VARCHAR(100) NOT NULL,
      note           VARCHAR(255),
      start_at       DATETIME NULL,
      created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_parties_host FOREIGN KEY (host_user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  // 기존에 만들어진 테이블에는 start_at 컬럼이 없을 수 있으므로 안전하게 추가한다.
  await pool.query(`ALTER TABLE parties ADD COLUMN IF NOT EXISTS start_at DATETIME NULL`);
  await pool.query(`ALTER TABLE parties ADD COLUMN IF NOT EXISTS ended_at DATETIME NULL`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS party_participants (
      id         INT AUTO_INCREMENT PRIMARY KEY,
      party_id   INT NOT NULL,
      user_id    INT NULL,
      nickname   VARCHAR(100) NOT NULL,
      line       VARCHAR(20),
      is_waiting TINYINT NOT NULL DEFAULT 0,
      joined_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_pp_party FOREIGN KEY (party_id) REFERENCES parties(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  // line에 라인 2개(예: "TOP,JG")까지 저장할 수 있도록 기존 테이블 컬럼 폭을 넉넉히 늘린다.
  await pool.query(`ALTER TABLE party_participants MODIFY COLUMN line VARCHAR(20)`);
  // 정원이 다 차도 추가로 신청한 사람은 "대기"로 들어갈 수 있게 하는 컬럼.
  await pool.query(`ALTER TABLE party_participants ADD COLUMN IF NOT EXISTS is_waiting TINYINT NOT NULL DEFAULT 0`);
  // user_id를 NULL 허용으로 변경 (운영진 수기 입력 시 계정 미연동 닉네임도 저장 가능)
  await pool.query(`ALTER TABLE party_participants MODIFY COLUMN user_id INT NULL`);
  // 기존 FK(user_id → users) 제거 (NULL 허용 후 FK가 있으면 NULL 삽입 시 오류)
  const [ppFkRows] = await pool.query(
    `SELECT CONSTRAINT_NAME FROM information_schema.KEY_COLUMN_USAGE
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'party_participants'
     AND COLUMN_NAME = 'user_id' AND REFERENCED_TABLE_NAME = 'users'`
  ) as any[];
  for (const row of ppFkRows) {
    try { await pool.query(`ALTER TABLE party_participants DROP FOREIGN KEY ${row.CONSTRAINT_NAME}`); } catch {}
  }
  // (party_id, user_id) UNIQUE는 user_id가 NULL이면 중복 허용이 되므로 제거
  const [ppUqRows] = await pool.query(
    `SELECT INDEX_NAME FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'party_participants'
     AND INDEX_NAME = 'uniq_party_user'`
  ) as any[];
  if ((ppUqRows as any[])[0]) {
    try { await pool.query(`ALTER TABLE party_participants DROP INDEX uniq_party_user`); } catch {}
  }

  // 파티 참가자 변경 이력 — 펑 시 전체 기간 동안 등록된 모든 클랜원 대상으로 전적 조회
  await pool.query(`
    CREATE TABLE IF NOT EXISTS party_participant_history (
      id         INT AUTO_INCREMENT PRIMARY KEY,
      party_id   INT NOT NULL,
      nickname   VARCHAR(100) NOT NULL,
      added_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_pph_party FOREIGN KEY (party_id) REFERENCES parties(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 내전 모집(신청) 단계용 테이블. 클랜원 클랜원은 이 모집 공고만 보고 신청/취소할 수 있고,
  // 점수표/경기 기록 같은 상세 데이터는 못 본다. 운영진이 모집을 열고(open),
  // 정원(기본 10명)이 다 차면 팀 생성기에서 이 모집 명단을 불러와 실제 경기(scrim_matches)를 시작한다.
  // 경기가 시작되면 status가 'started'로 바뀐다.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS scrim_recruits (
      id            INT AUTO_INCREMENT PRIMARY KEY,
      mode          VARCHAR(20) NOT NULL,
      max_size      INT NOT NULL DEFAULT 10,
      status        VARCHAR(20) NOT NULL DEFAULT 'open',
      note          VARCHAR(255),
      created_by    INT NOT NULL,
      match_id      INT NULL,
      created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_recruit_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS scrim_recruit_participants (
      id          INT AUTO_INCREMENT PRIMARY KEY,
      recruit_id  INT NOT NULL,
      user_id     INT NOT NULL,
      member_id   INT NOT NULL,
      nickname    VARCHAR(100) NOT NULL,
      line        VARCHAR(20),
      joined_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_recruit_user (recruit_id, user_id),
      CONSTRAINT fk_recruit_part_recruit FOREIGN KEY (recruit_id) REFERENCES scrim_recruits(id) ON DELETE CASCADE,
      CONSTRAINT fk_recruit_part_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 포인트 로그 테이블
  await pool.query(`
    CREATE TABLE IF NOT EXISTS point_logs (
      id          INT AUTO_INCREMENT PRIMARY KEY,
      member_id   INT NOT NULL,
      points      INT NOT NULL,
      type        VARCHAR(20) NOT NULL,
      games       INT NOT NULL DEFAULT 0,
      comment     VARCHAR(255),
      given_by    INT NULL,
      ref_id      INT NULL,
      created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_pl_member FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await pool.query(`ALTER TABLE point_logs ADD COLUMN IF NOT EXISTS party_count INT NOT NULL DEFAULT 0`);
  await pool.query(`ALTER TABLE point_logs ADD COLUMN IF NOT EXISTS ref_table VARCHAR(20) NULL`);
  await pool.query(`ALTER TABLE point_logs ADD COLUMN IF NOT EXISTS with_members VARCHAR(500) NULL`);
  // 활동티어 조정 기록: 운영진이 활동 점수를 손으로 더하거나 뺀 내역 (lib/activityTier.ts 참고)
  // 활동 점수 = point_logs 의 적립(플러스) 합계 중 활동 종류만 + 이 테이블의 조정 합계. 포인트를 써도 줄지 않는다.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS activity_adjust_logs (
      id          INT AUTO_INCREMENT PRIMARY KEY,
      member_id   INT NOT NULL,
      delta       INT NOT NULL,
      comment     VARCHAR(255) NOT NULL,
      given_by    INT NULL,
      created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_member (member_id),
      CONSTRAINT fk_aal_member FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  // 활동 점수 합계를 빨리 구하려고 (member_id, type) 인덱스
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_pl_member_type ON point_logs (member_id, type)`);
  // 수습 동반 10점 중복 방지: 클랜원이 특정 수습에게 한 번만 보너스 지급
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rookie_bonus_log (
      id              INT AUTO_INCREMENT PRIMARY KEY,
      member_id       INT NOT NULL,
      rookie_member_id INT NOT NULL,
      created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_rookie_bonus (member_id, rookie_member_id),
      CONSTRAINT fk_rbl_member FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE,
      CONSTRAINT fk_rbl_rookie FOREIGN KEY (rookie_member_id) REFERENCES members(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await pool.query(`ALTER TABLE members ADD COLUMN IF NOT EXISTS total_points INT NOT NULL DEFAULT 0`);
  await pool.query(`ALTER TABLE members ADD COLUMN IF NOT EXISTS gender VARCHAR(1) NULL`);
  await pool.query(`ALTER TABLE members ADD COLUMN IF NOT EXISTS birth_date DATE NULL`);
  await pool.query(`ALTER TABLE members ADD COLUMN IF NOT EXISTS birth_year INT NULL`);
  await pool.query(`ALTER TABLE members ADD COLUMN IF NOT EXISTS position VARCHAR(20) NULL DEFAULT '클랜원'`);
  await pool.query(`ALTER TABLE members ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'active'`);
  await pool.query(`ALTER TABLE members ADD COLUMN IF NOT EXISTS status_note VARCHAR(255) NULL`);
  await pool.query(`ALTER TABLE members ADD COLUMN IF NOT EXISTS promoted_at DATETIME NULL`);
  await pool.query(`ALTER TABLE members ADD COLUMN IF NOT EXISTS withdrew_at DATE NULL`);

  // 추방 테이블
  await pool.query(`
    CREATE TABLE IF NOT EXISTS blacklist (
      id         INT AUTO_INCREMENT PRIMARY KEY,
      member_id  INT NOT NULL,
      reason     VARCHAR(500),
      added_at   DATE NOT NULL,
      given_by   INT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_bl_member FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS scrim_only TINYINT NOT NULL DEFAULT 0`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'active'`);
  // 세션 무효화용 버전. 비밀번호 변경/초기화 시 +1 되어 기존 로그인 쿠키가 모두 만료된다.
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INT NOT NULL DEFAULT 0`);
  await seedScrimOnlyAccount(pool);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS warnings (
      id         INT AUTO_INCREMENT PRIMARY KEY,
      member_id  INT NOT NULL,
      type       VARCHAR(30) NOT NULL,
      reason     VARCHAR(500),
      warned_at  DATE NOT NULL,
      given_by   INT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_warn_member FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS member_friends (
      id         INT AUTO_INCREMENT PRIMARY KEY,
      member_id  INT NOT NULL,
      friend_id  INT NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_friend (member_id, friend_id),
      CONSTRAINT fk_mf_member FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE,
      CONSTRAINT fk_mf_friend FOREIGN KEY (friend_id) REFERENCES members(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS party_point_settings (
      mode       VARCHAR(20) NOT NULL PRIMARY KEY,
      points     INT NOT NULL DEFAULT 0,
      min_games  INT NOT NULL DEFAULT 3
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  // 기본값 없으면 삽입
  await pool.query(`
    INSERT IGNORE INTO party_point_settings (mode, points, min_games) VALUES
      ('aram', 5, 4),
      ('normal', 5, 3),
      ('flex', 10, 3),
      ('solo', 5, 3)
  `);

  // 내전 전용 MMR 테이블
  await pool.query(`
    CREATE TABLE IF NOT EXISTS scrim_ratings (
      member_id  INT NOT NULL PRIMARY KEY,
      mmr        INT NOT NULL DEFAULT 0,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      CONSTRAINT fk_sr_member FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 내전 MMR 변동 로그
  await pool.query(`
    CREATE TABLE IF NOT EXISTS scrim_mmr_logs (
      id         INT AUTO_INCREMENT PRIMARY KEY,
      member_id  INT NOT NULL,
      match_id   INT NOT NULL,
      delta      INT NOT NULL,
      mmr_after  INT NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_mmr_log (member_id, match_id),
      CONSTRAINT fk_sml_member FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE,
      CONSTRAINT fk_sml_match FOREIGN KEY (match_id) REFERENCES scrim_matches(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS shop_items (
      id         INT AUTO_INCREMENT PRIMARY KEY,
      name       VARCHAR(100) NOT NULL,
      cost       INT NOT NULL DEFAULT 0,
      cond       VARCHAR(50),
      note       VARCHAR(255),
      sort_order INT NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 경매 참여자 사전 등록 (라인 + 주챔피언)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS auction_roster (
      id         INT AUTO_INCREMENT PRIMARY KEY,
      member_id  INT NOT NULL UNIQUE,
      line       VARCHAR(10) NULL,
      champ1     VARCHAR(50) NULL,
      champ2     VARCHAR(50) NULL,
      champ3     VARCHAR(50) NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      CONSTRAINT fk_roster_member FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 경매 참여자 소개사진 (입찰 시작 전에 보여주는 이미지)
  // - 폴링 쿼리가 가벼워지도록 auction_roster와 분리해서 보관한다.
  // - ver: 업로드 시각(ms). 이미지 URL에 붙여 브라우저 캐시를 갱신한다.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS auction_intro (
      member_id  INT NOT NULL PRIMARY KEY,
      mime       VARCHAR(50) NOT NULL,
      data       MEDIUMBLOB NOT NULL,
      ver        BIGINT NOT NULL,
      CONSTRAINT fk_intro_member FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 경매 세션
  await pool.query(`
    CREATE TABLE IF NOT EXISTS auction_sessions (
      id           INT AUTO_INCREMENT PRIMARY KEY,
      status       VARCHAR(20) NOT NULL DEFAULT 'waiting',
      current_idx  INT NOT NULL DEFAULT 0,
      created_by   INT NOT NULL,
      created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_auction_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 경매 참가자 (팀장 + 일반 선수)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS auction_players (
      id           INT AUTO_INCREMENT PRIMARY KEY,
      session_id   INT NOT NULL,
      member_id    INT NOT NULL,
      is_captain   TINYINT NOT NULL DEFAULT 0,
      points       INT NOT NULL DEFAULT 0,
      team_id      INT NULL,
      sort_order   INT NOT NULL DEFAULT 0,
      CONSTRAINT fk_ap_session FOREIGN KEY (session_id) REFERENCES auction_sessions(id) ON DELETE CASCADE,
      CONSTRAINT fk_ap_member FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await pool.query(`ALTER TABLE auction_players ADD COLUMN IF NOT EXISTS champ1 VARCHAR(50) NULL`);
  await pool.query(`ALTER TABLE auction_players ADD COLUMN IF NOT EXISTS champ2 VARCHAR(50) NULL`);
  await pool.query(`ALTER TABLE auction_players ADD COLUMN IF NOT EXISTS champ3 VARCHAR(50) NULL`);
  await pool.query(`ALTER TABLE auction_sessions ADD COLUMN IF NOT EXISTS timer_started TINYINT NOT NULL DEFAULT 0`);
  await pool.query(`ALTER TABLE auction_sessions ADD COLUMN IF NOT EXISTS timer_started_at BIGINT NULL`);
  await pool.query(`ALTER TABLE auction_sessions ADD COLUMN IF NOT EXISTS awarded_player_id INT NULL`);
  // 경매 방식: member = 팀원 경매(참여자 중 팀장, 팀장 라인 제외 4명 경매), team = 팀 경매(참여자가 아닌 클랜원이 팀장, 5라인 전부 경매)
  await pool.query(`ALTER TABLE auction_sessions ADD COLUMN IF NOT EXISTS auction_type VARCHAR(10) NOT NULL DEFAULT 'member'`);

  // 경매 플랜카드 (경매 시작 전 대기 화면에 크게 보여주는 이미지, 세션별 1장)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS auction_banner (
      session_id INT NOT NULL PRIMARY KEY,
      mime       VARCHAR(50) NOT NULL,
      data       MEDIUMBLOB NOT NULL,
      ver        BIGINT NOT NULL,
      CONSTRAINT fk_banner_session FOREIGN KEY (session_id) REFERENCES auction_sessions(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 경매 입찰 기록
  await pool.query(`
    CREATE TABLE IF NOT EXISTS auction_bids (
      id           INT AUTO_INCREMENT PRIMARY KEY,
      session_id   INT NOT NULL,
      player_id    INT NOT NULL,
      captain_id   INT NOT NULL,
      points       INT NOT NULL,
      created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_ab_session FOREIGN KEY (session_id) REFERENCES auction_sessions(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 솔랭내기 세션
  await pool.query(`
    CREATE TABLE IF NOT EXISTS solorank_sessions (
      id          INT AUTO_INCREMENT PRIMARY KEY,
      name        VARCHAR(100) NULL,
      total_games INT NOT NULL DEFAULT 5,
      status      VARCHAR(20) NOT NULL DEFAULT 'waiting',
      created_by  INT NOT NULL,
      created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_sr_session_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 솔랭내기 참여자 (team: 1 or 2)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS solorank_participants (
      id          INT AUTO_INCREMENT PRIMARY KEY,
      session_id  INT NOT NULL,
      member_id   INT NOT NULL,
      team        TINYINT NOT NULL,
      CONSTRAINT fk_srp_session FOREIGN KEY (session_id) REFERENCES solorank_sessions(id) ON DELETE CASCADE,
      CONSTRAINT fk_srp_member FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 솔랭내기 판 결과
  await pool.query(`
    CREATE TABLE IF NOT EXISTS solorank_games (
      id          INT AUTO_INCREMENT PRIMARY KEY,
      session_id  INT NOT NULL,
      game_no     INT NOT NULL,
      winner_team TINYINT NOT NULL,
      created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_sg (session_id, game_no),
      CONSTRAINT fk_sgg_session FOREIGN KEY (session_id) REFERENCES solorank_sessions(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`ALTER TABLE solorank_sessions ADD COLUMN IF NOT EXISTS start_at DATETIME NULL`);

  // 솔랭 티어 전체 동기화 실행 기록 (자동 스케줄러 / 운영진 전체 동기화)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS solo_sync_runs (
      id            INT AUTO_INCREMENT PRIMARY KEY,
      trigger_type  VARCHAR(10) NOT NULL,          -- auto | manual
      started_at    DATETIME NOT NULL,
      finished_at   DATETIME NULL,                 -- NULL 이면 진행 중(또는 서버가 도중에 꺼짐)
      total         INT NOT NULL DEFAULT 0,
      processed     INT NOT NULL DEFAULT 0,
      error_count   INT NOT NULL DEFAULT 0,
      errors        TEXT NULL,
      rate_limited  TINYINT NOT NULL DEFAULT 0,
      KEY idx_started (started_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 클랜 공유 캘린더 일정 (운영진이 추가/수정, 전원 조회)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS calendar_events (
      id          INT AUTO_INCREMENT PRIMARY KEY,
      title       VARCHAR(100) NOT NULL,
      start_date  DATE NOT NULL,
      end_date    DATE NOT NULL,                 -- 하루 일정이면 start_date와 같음
      start_time  VARCHAR(5) NULL,               -- 'HH:MM', NULL이면 종일
      end_time    VARCHAR(5) NULL,
      color       VARCHAR(10) NOT NULL DEFAULT 'blue',
      memo        VARCHAR(500) NULL,
      created_by  INT NULL,
      created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at  DATETIME NULL,
      KEY idx_range (start_date, end_date)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 미니게임 > 에임 연습 기록 (한 판마다 한 줄, 랭킹은 1인 최고점)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS aim_records (
      id          INT AUTO_INCREMENT PRIMARY KEY,
      user_id     INT NOT NULL,                  -- users.id
      nickname    VARCHAR(100) NOT NULL,         -- 기록 당시 닉네임
      score       INT NOT NULL,
      hits        INT NOT NULL,
      misses      INT NOT NULL,
      avg_ms      INT NOT NULL,                  -- 맞힌 간격 평균(ms)
      created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_user_score (user_id, score),
      KEY idx_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 미니게임 > 테트리스 40줄 기록 (한 판마다 한 줄, 랭킹은 1인 최단 시간)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS tetris_records (
      id          INT AUTO_INCREMENT PRIMARY KEY,
      user_id     INT NOT NULL,                  -- users.id
      nickname    VARCHAR(100) NOT NULL,         -- 기록 당시 닉네임
      time_ms     INT NOT NULL,                  -- 40줄 지우는 데 걸린 시간
      pieces      INT NOT NULL,                  -- 놓은 블록 수
      created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_user_time (user_id, time_ms),
      KEY idx_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 미니게임 > 사과게임 기록 (한 판마다 한 줄, 랭킹은 1인 최고점)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS apple_records (
      id          INT AUTO_INCREMENT PRIMARY KEY,
      user_id     INT NOT NULL,                  -- users.id
      nickname    VARCHAR(100) NOT NULL,         -- 기록 당시 닉네임
      score       INT NOT NULL,                  -- 없앤 사과 수
      moves       INT NOT NULL,                  -- 묶은 횟수
      created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_user_score (user_id, score),
      KEY idx_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 미니게임 > 죽림고수 기록 (한 판마다 한 줄, 랭킹은 1인 최고 버틴 시간)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS bamboo_records (
      id          INT AUTO_INCREMENT PRIMARY KEY,
      user_id     INT NOT NULL,                  -- users.id
      nickname    VARCHAR(100) NOT NULL,         -- 기록 당시 닉네임
      time_ms     INT NOT NULL,                  -- 버틴 시간(ms)
      ticks       INT NOT NULL,                  -- 버틴 틱 수 (1초 = 60틱, 서버가 다시 돌려서 확인한 값)
      created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_user_time (user_id, time_ms),
      KEY idx_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 미니게임 > 길건너기 기록 (한 판마다 한 줄, 랭킹은 1인 최고 거리)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS crossy_records (
      id          INT AUTO_INCREMENT PRIMARY KEY,
      user_id     INT NOT NULL,                  -- users.id
      nickname    VARCHAR(100) NOT NULL,         -- 기록 당시 닉네임
      score       INT NOT NULL,                  -- 가장 멀리 간 줄 수 (서버가 다시 돌려서 확인한 값)
      ticks       INT NOT NULL,                  -- 걸린 틱 수 (1초 = 30틱)
      created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_user_score (user_id, score),
      KEY idx_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 미니게임 > 수박게임 기록 (한 판마다 한 줄, 랭킹은 1인 최고 누적 점수)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS suika_records (
      id          INT AUTO_INCREMENT PRIMARY KEY,
      user_id     INT NOT NULL,                  -- users.id
      nickname    VARCHAR(100) NOT NULL,         -- 기록 당시 닉네임
      score       INT NOT NULL,                  -- 합쳐서 얻은 누적 점수 (서버가 다시 돌려서 확인한 값)
      ticks       INT NOT NULL,                  -- 걸린 틱 수 (1초 = 60틱)
      drops       INT NOT NULL,                  -- 떨어뜨린 과일 수
      created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_user_score (user_id, score),
      KEY idx_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 미니게임 > 블록블라스트 기록 (한 판마다 한 줄, 랭킹은 1인 최고 점수)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS blockblast_records (
      id            INT AUTO_INCREMENT PRIMARY KEY,
      user_id       INT NOT NULL,                  -- users.id
      nickname      VARCHAR(100) NOT NULL,         -- 기록 당시 닉네임
      score         INT NOT NULL,                  -- 점수 (서버가 놓기 기록을 다시 돌려서 확인한 값)
      moves         INT NOT NULL,                  -- 놓은 블록 수
      lines_cleared INT NOT NULL,                  -- 지운 줄 수
      created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_user_score (user_id, score),
      KEY idx_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 미니게임 > 경품뽑기 (20×20 = 400칸, 판마다 경품 자리는 만들 때 정해지고 화면에는 뽑힌 칸만 알려준다)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS lottery_boards (
      id          INT AUTO_INCREMENT PRIMARY KEY,
      status      VARCHAR(10) NOT NULL DEFAULT 'open',   -- open | closed (다 뽑혔거나 운영진이 새 판을 열면 closed)
      created_by  INT NULL,                              -- users.id (첫 판은 NULL)
      created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      closed_at   DATETIME NULL,
      KEY idx_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS lottery_cells (
      board_id    INT NOT NULL,
      idx         SMALLINT NOT NULL,                     -- 0 ~ 399 (줄 * 20 + 칸)
      prize       TINYINT NOT NULL DEFAULT 0,            -- 0 = 꽝, 1 ~ 5등
      user_id     INT NULL,                              -- 뽑은 사람 (NULL = 아직 안 뽑힘)
      nickname    VARCHAR(100) NULL,
      drawn_at    DATETIME NULL,
      PRIMARY KEY (board_id, idx),
      CONSTRAINT fk_lottery_cell_board FOREIGN KEY (board_id) REFERENCES lottery_boards(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  // 당첨 기록 (꽝 제외). 1 · 2등은 운영진이 전달하면 done, 3~5등은 바로 지급돼서 done
  await pool.query(`
    CREATE TABLE IF NOT EXISTS lottery_wins (
      id          INT AUTO_INCREMENT PRIMARY KEY,
      board_id    INT NOT NULL,
      idx         SMALLINT NOT NULL,
      user_id     INT NOT NULL,
      member_id   INT NULL,
      nickname    VARCHAR(100) NOT NULL,
      prize       TINYINT NOT NULL,
      status      VARCHAR(10) NOT NULL DEFAULT 'pending', -- pending | done
      created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      done_at     DATETIME NULL,
      done_by     INT NULL,
      KEY idx_user (user_id),
      KEY idx_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  // 가챠 쿠폰 보관함 (사용처는 나중에 만든다. used_at 이 NULL 이면 아직 안 쓴 쿠폰)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS gacha_coupons (
      id          INT AUTO_INCREMENT PRIMARY KEY,
      user_id     INT NOT NULL,
      member_id   INT NULL,
      source      VARCHAR(30) NOT NULL,                  -- 어디서 받았는지 (lottery)
      ref_id      INT NULL,                              -- lottery_wins.id
      created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      used_at     DATETIME NULL,
      used_for    VARCHAR(100) NULL,
      KEY idx_user_unused (user_id, used_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 미니게임 > 틀린그림 찾기 기록 (한 판마다 한 줄, 랭킹은 1인 최단 시간)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS spot_records (
      id          INT AUTO_INCREMENT PRIMARY KEY,
      user_id     INT NOT NULL,                  -- users.id
      nickname    VARCHAR(100) NOT NULL,         -- 기록 당시 닉네임
      time_ms     INT NOT NULL,                  -- 5판 다 찾은 시간 + 헛클릭 벌점
      misses      INT NOT NULL,                  -- 헛클릭 수
      created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_user_time (user_id, time_ms),
      KEY idx_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 미니게임 > 카드 짝 맞추기 기록 (한 판마다 한 줄, 랭킹은 1인 최단 시간)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS memory_records (
      id          INT AUTO_INCREMENT PRIMARY KEY,
      user_id     INT NOT NULL,                  -- users.id
      nickname    VARCHAR(100) NOT NULL,         -- 기록 당시 닉네임
      time_ms     INT NOT NULL,                  -- 첫 카드 ~ 마지막 짝까지 걸린 시간 (서버가 잰 값)
      flips       INT NOT NULL,                  -- 뒤집은 횟수
      created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_user_time (user_id, time_ms),
      KEY idx_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 미니게임 > 사천성 1~8단계 기록 (한 판마다 한 줄, 랭킹은 1인 최단 시간)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS sichuan_records (
      id          INT AUTO_INCREMENT PRIMARY KEY,
      user_id     INT NOT NULL,                  -- users.id
      nickname    VARCHAR(100) NOT NULL,         -- 기록 당시 닉네임
      time_ms     INT NOT NULL,                  -- 1단계 시작 ~ 8단계 끝까지 걸린 시간
      moves       INT NOT NULL,                  -- 없앤 짝 수 (서버가 다시 따라가 확인한 값)
      shuffles    INT NOT NULL,                  -- 막혀서 자동으로 섞인 횟수
      created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_user_time (user_id, time_ms),
      KEY idx_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 미니게임 > 지뢰찾기 중급 기록 (한 판마다 한 줄, 랭킹은 1인 최단 시간)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS minesweeper_records (
      id          INT AUTO_INCREMENT PRIMARY KEY,
      user_id     INT NOT NULL,                  -- users.id
      nickname    VARCHAR(100) NOT NULL,         -- 기록 당시 닉네임
      time_ms     INT NOT NULL,                  -- 첫 클릭 ~ 마지막 칸을 열 때까지 (서버 시간과 맞춰 본 값)
      clicks      INT NOT NULL,                  -- 칸 열기 요청 수
      created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_user_time (user_id, time_ms),
      KEY idx_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 방꾸미기 > 산 물건 (가구 · 벽지 · 바닥 · 프로필 테두리). 한 번 살 때마다 한 줄
  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_items (
      id          INT AUTO_INCREMENT PRIMARY KEY,
      user_id     INT NOT NULL,                  -- users.id
      item_key    VARCHAR(40) NOT NULL,          -- lib/roomShared.ts CATALOG의 key
      price       INT NOT NULL DEFAULT 0,        -- 살 때 쓴 포인트
      created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_user_item (user_id, item_key)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 방꾸미기 > 사용자별 방 배치 + 끼고 있는 프로필 테두리
  // 미니게임 > 오목 대국 기록 (한 판마다 한 줄). 순위(승률)와 판돈 정산에 쓴다.
  // status: playing(진행 중 · 판돈 보관 중) / done(끝남) / void(취소 · 판돈 돌려줌)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS omok_games (
      id               INT AUTO_INCREMENT PRIMARY KEY,
      black_user_id    INT NOT NULL,                  -- users.id
      black_nickname   VARCHAR(100) NOT NULL,         -- 대국 당시 닉네임
      black_member_id  INT NULL,                      -- 판돈을 뺀 members.id
      white_user_id    INT NOT NULL,
      white_nickname   VARCHAR(100) NOT NULL,
      white_member_id  INT NULL,
      bet              INT NOT NULL DEFAULT 0,        -- 한 사람이 건 포인트
      status           VARCHAR(10) NOT NULL DEFAULT 'playing',
      winner_color     TINYINT NULL,                  -- 1 흑 · 2 백 · NULL 무승부
      end_reason       VARCHAR(10) NULL,              -- five | resign | timeout | left | full
      move_count       INT NOT NULL DEFAULT 0,
      server_token     VARCHAR(32) NOT NULL,          -- 대국을 연 서버 프로세스 (재시작 후 남은 판 정리용)
      started_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      ended_at         DATETIME NULL,
      KEY idx_black (black_user_id, status),
      KEY idx_white (white_user_id, status),
      KEY idx_status_ended (status, ended_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 미니게임 > 장기 대국 기록 (한 판마다 한 줄). omok_games와 같은 방식 — 순위(승률)와 판돈 정산에 쓴다.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS janggi_games (
      id               INT AUTO_INCREMENT PRIMARY KEY,
      cho_user_id      INT NOT NULL,                  -- 초(먼저 두는 쪽) users.id
      cho_nickname     VARCHAR(100) NOT NULL,
      cho_member_id    INT NULL,                      -- 판돈을 뺀 members.id
      han_user_id      INT NOT NULL,                  -- 한
      han_nickname     VARCHAR(100) NOT NULL,
      han_member_id    INT NULL,
      bet              INT NOT NULL DEFAULT 0,        -- 한 사람이 건 포인트
      status           VARCHAR(10) NOT NULL DEFAULT 'playing',
      winner_side      TINYINT NULL,                  -- 1 초 · 2 한 · NULL 무승부
      end_reason       VARCHAR(12) NULL,              -- checkmate | resign | timeout | left | stalemate | limit
      move_count       INT NOT NULL DEFAULT 0,
      cho_formation    VARCHAR(8) NULL,               -- 상차림 (마상마상 등)
      han_formation    VARCHAR(8) NULL,
      server_token     VARCHAR(32) NOT NULL,
      started_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      ended_at         DATETIME NULL,
      KEY idx_cho (cho_user_id, status),
      KEY idx_han (han_user_id, status),
      KEY idx_status_ended (status, ended_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 미니게임 > 주간 순위 보상 (게임 · 주 · 등수마다 한 줄). 같은 주를 두 번 주지 않게 UNIQUE. lib/weeklyReward.ts
  await pool.query(`
    CREATE TABLE IF NOT EXISTS minigame_weekly_rewards (
      id            INT AUTO_INCREMENT PRIMARY KEY,
      game          VARCHAR(20) NOT NULL,          -- aim | tetris | apple | bamboo | memory | sichuan | spot | crossy | suika | blockblast | minesweeper
      week_start    DATE NOT NULL,                 -- 그 주 월요일
      place         TINYINT NOT NULL,              -- 1 · 2 · 3등
      user_id       INT NOT NULL,                  -- users.id
      nickname      VARCHAR(100) NOT NULL,
      member_id     INT NULL,                      -- 포인트를 받은 members.id (연결 안 됐으면 NULL · 0P)
      points        INT NOT NULL DEFAULT 0,
      record_value  INT NOT NULL,                  -- 그 주 최고 기록 (점수 또는 ms)
      created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_game_week_place (game, week_start, place)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_rooms (
      user_id     INT NOT NULL PRIMARY KEY,      -- users.id
      wallpaper   VARCHAR(40) NULL,
      flooring    VARCHAR(40) NULL,
      items       TEXT NULL,                     -- 배치 JSON [{k,x,y,r} | {k,wall,u}]
      frame       VARCHAR(40) NULL,              -- 프로필 테두리 key
      updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await pool.query(`ALTER TABLE user_rooms ADD COLUMN IF NOT EXISTS icon VARCHAR(40) NULL`); // 프로필 아이콘 key
  await pool.query(`ALTER TABLE user_rooms ADD COLUMN IF NOT EXISTS size TINYINT NOT NULL DEFAULT ${ROOM_SIZE}`); // 방 한 변 칸 수 (방 넓히기)
  await pool.query(`ALTER TABLE user_rooms ALTER COLUMN size SET DEFAULT ${ROOM_SIZE}`); // 2026-12-04 기본 8 → 10
  await pool.query(`ALTER TABLE user_rooms ADD COLUMN IF NOT EXISTS extra_rooms TEXT NULL`); // 옆방 JSON [{wallpaper,flooring,items,size}] (방 2번부터)

  // 방꾸미기 > 좋아요 (집주인 한 명에게 한 사람당 하나. PRIMARY KEY가 중복을 막는다)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS room_likes (
      owner_id    INT NOT NULL,                  -- 집주인 users.id
      user_id     INT NOT NULL,                  -- 누른 사람 users.id
      created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (owner_id, user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 방꾸미기 > 방명록 한마디
  await pool.query(`
    CREATE TABLE IF NOT EXISTS room_guestbook (
      id          INT AUTO_INCREMENT PRIMARY KEY,
      owner_id    INT NOT NULL,                  -- 집주인 users.id
      user_id     INT NOT NULL,                  -- 글쓴이 users.id
      message     VARCHAR(100) NOT NULL,         -- lib/roomSocialShared.ts GUESTBOOK_MAX_LEN
      created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_guestbook_owner (owner_id, id),
      KEY idx_guestbook_user (user_id, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 라이어 게임 주제 · 제시어 (운영진이 라이어 게임 화면의 '주제 관리'에서 추가 · 수정)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS liar_topics (
      id          INT AUTO_INCREMENT PRIMARY KEY,
      name        VARCHAR(30) NOT NULL,
      sort_order  INT NOT NULL DEFAULT 0,
      created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_liar_topic_name (name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS liar_words (
      id          INT AUTO_INCREMENT PRIMARY KEY,
      topic_id    INT NOT NULL,
      word        VARCHAR(30) NOT NULL,
      created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_liar_word (topic_id, word),
      CONSTRAINT fk_liar_word_topic FOREIGN KEY (topic_id) REFERENCES liar_topics(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 한 번만 돌리는 데이터 정리 기록 (이름이 있으면 이미 돌린 것)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_migrations (
      name    VARCHAR(80) NOT NULL PRIMARY KEY,
      ran_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await giftTestPeriodItems(pool);
  await roomBase10Refund(pool);
  await lotteryCouponTriple(pool);
  await seedLiarTopics(pool);
  await seedLiarTopicsMore(pool);

  await seedDefaultAdmin(pool);
  await seedScrimRatings(pool);
}

// 방꾸미기 가구 규칙 바뀜 (한 번만): 가구는 누구나 종류마다 2개씩 가진 것으로 치고, 추가만 산다.
// 지금 방에 놓여 있는 것 중 가진 것보다 많은 만큼 소유로 넣어 준다 (user_items에 price = 0, 포인트는 안 빠진다).
// - 벽지 · 바닥 · 착용 중인 테두리 · 아이콘도 같은 방식으로 (테스트 기간에 무료로 쓰던 것)
// - 예전 지급(room_test_period_gift_2026_11)이 이미 돌았다면 그때 준 가구 몫(price = 0 가구 줄)은 지우고 새 규칙으로 다시 계산한다.
//   price = 0인 user_items는 이 지급으로만 생긴다 (상점 구매는 항상 1P 이상).
// - app_migrations에 이름을 먼저 넣고 시작한다 → 서버가 여러 번 켜지거나 동시에 떠도 한 번만 지급된다.
async function giftTestPeriodItems(pool: mysql.Pool): Promise<void> {
  const NAME = "room_furniture_two_free_2026_11";
  const OLD_NAME = "room_test_period_gift_2026_11";
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [ins] = await conn.query("INSERT IGNORE INTO app_migrations (name) VALUES (?)", [NAME]) as [any, unknown];
    if (!ins.affectedRows) { await conn.rollback(); return; } // 이미 지급함

    const [[old]] = await conn.query("SELECT COUNT(*) AS n FROM app_migrations WHERE name = ?", [OLD_NAME]) as [any[], unknown];
    let removed = 0;
    if (Number(old?.n ?? 0) > 0) {
      const furnitureKeys = Object.values(CATALOG_MAP).filter(c => isFurniture(c.cat)).map(c => c.key);
      const [del] = await conn.query("DELETE FROM user_items WHERE price = 0 AND item_key IN (?)", [furnitureKeys]) as [any, unknown];
      removed = Number(del.affectedRows ?? 0);
    } else {
      await conn.query("INSERT IGNORE INTO app_migrations (name) VALUES (?)", [OLD_NAME]); // 예전 지급은 이제 돌 필요 없다
    }

    const [rooms] = await conn.query("SELECT user_id, wallpaper, flooring, items, extra_rooms, frame, icon FROM user_rooms") as [any[], unknown];
    const [ownRows] = await conn.query("SELECT user_id, item_key, COUNT(*) AS n FROM user_items GROUP BY user_id, item_key") as [any[], unknown];
    const owned = new Map<number, Record<string, number>>();
    for (const r of ownRows) {
      const o = owned.get(r.user_id) ?? {};
      o[r.item_key] = Number(r.n);
      owned.set(r.user_id, o);
    }
    const parse = (json: string | null): unknown[] => { try { const v = JSON.parse(json ?? "null"); return Array.isArray(v) ? v : []; } catch { return []; } };

    let total = 0;
    for (const r of rooms) {
      // 놓여 있는 것 세기: 메인 방 + 옆방 가구, 벽지 · 바닥 (방마다), 끼고 있는 테두리 · 아이콘
      const placed: Record<string, number> = {};
      const once = new Set<string>();
      const countItems = (items: unknown[]) => {
        for (const p of items as Placement[]) if (p && CATALOG_MAP[p.k] && CATALOG_MAP[p.k].cat !== "door") placed[p.k] = (placed[p.k] ?? 0) + 1; // 문 · 출구 발판은 지급 대상 아님
      };
      countItems(parse(r.items));
      for (const x of [r.wallpaper, r.flooring, r.frame, r.icon]) if (x && CATALOG_MAP[x]) once.add(x);
      for (const extra of parse(r.extra_rooms) as { items?: unknown[]; wallpaper?: string; flooring?: string }[]) {
        countItems(Array.isArray(extra?.items) ? extra.items : []);
        for (const x of [extra?.wallpaper, extra?.flooring]) if (x && CATALOG_MAP[x]) once.add(x);
      }
      for (const k of once) placed[k] = Math.max(placed[k] ?? 0, 1);

      const mine = owned.get(r.user_id) ?? {};
      for (const [key, n] of Object.entries(placed)) {
        const missing = n - availableCount(mine, key);
        for (let i = 0; i < missing; i++) {
          await conn.query("INSERT INTO user_items (user_id, item_key, price) VALUES (?, ?, 0)", [r.user_id, key]);
          total++;
        }
      }
    }
    await conn.commit();
    console.log(`[db] 방꾸미기 가구 지급: ${rooms.length}명 확인, ${total}개 지급${removed ? ` (예전 지급 ${removed}개 정리)` : ""}`);
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error("[db] 방꾸미기 가구 지급 실패 (다음 실행 때 다시 시도)", err);
  } finally {
    conn.release();
  }
}

// 방 기본 크기 8 × 8 → 10 × 10 (2026-12-04, 한 번만)
// - 방 넓히기에 쓴 포인트를 전부 돌려준다: point_logs의 '[방꾸미기] … 넓히기 a×a → b×b' (type 'shop', 마이너스) 합계를 사람마다 더해 주고
//   '[방꾸미기] 기본 방 10×10 변경 · 방 넓히기 N번 환불' 로 남긴다.
// - 방 크기는 지금 크기와 10 중 큰 쪽 (넓혀 둔 11 · 12칸 방은 그대로). 10보다 작게 저장된 방(메인 · 옆방)은 10으로 바꾸고
//   출구 발판은 새 앞쪽 끝 줄로 옮긴다 (안 옮기면 발판이 앞쪽 끝 줄이 아니라서 저장이 막힌다).
// - app_migrations에 이름을 먼저 넣고 시작 → 서버가 여러 번 켜져도 한 번만 환불된다.
async function roomBase10Refund(pool: mysql.Pool): Promise<void> {
  const NAME = "room_base10_expand_refund_2026_12";
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [ins] = await conn.query("INSERT IGNORE INTO app_migrations (name) VALUES (?)", [NAME]) as [any, unknown];
    if (!ins.affectedRows) { await conn.rollback(); return; } // 이미 함

    // 1) 넓히기에 쓴 포인트 환불
    const [spent] = await conn.query(
      `SELECT member_id, -SUM(points) AS paid, COUNT(*) AS n FROM point_logs
       WHERE type = 'shop' AND points < 0 AND comment LIKE '[방꾸미기]%넓히기 %×%'
       GROUP BY member_id`
    ) as [any[], unknown];
    let refundPeople = 0, refundTotal = 0;
    for (const s of spent) {
      const paid = Number(s.paid);
      if (!(paid > 0)) continue;
      await conn.query("UPDATE members SET total_points = total_points + ? WHERE id = ?", [paid, s.member_id]);
      await conn.query(
        `INSERT INTO point_logs (member_id, points, type, games, comment, given_by) VALUES (?, ?, 'shop', 0, ?, NULL)`,
        [s.member_id, paid, `[방꾸미기] 기본 방 10×10 변경 · 방 넓히기 ${Number(s.n)}번 환불`]
      );
      refundPeople++; refundTotal += paid;
    }

    // 2) 10칸보다 작게 저장된 방은 10칸으로 (출구 발판도 같이 옮긴다)
    const parse = (json: string | null): unknown => { try { return JSON.parse(json ?? "null"); } catch { return null; } };
    const [rows] = await conn.query("SELECT user_id, items, size, extra_rooms FROM user_rooms") as [any[], unknown];
    let grown = 0;
    for (const r of rows) {
      const size = Number(r.size);
      if (Number.isInteger(size) && size < ROOM_SIZE) {
        const items = parse(r.items);
        const next = Array.isArray(items) ? growRoomItems(items as Placement[], size, ROOM_SIZE) : items;
        await conn.query("UPDATE user_rooms SET size = ?, items = ? WHERE user_id = ?",
          [ROOM_SIZE, next === null ? r.items : JSON.stringify(next), r.user_id]);
        grown++;
      }
      const extra = parse(r.extra_rooms);
      if (Array.isArray(extra)) {
        let changed = false;
        const fixed = extra.map((room: any) => {
          if (!room || typeof room !== "object") return room;
          const s = Number(room.size);
          const from = Number.isInteger(s) ? s : 8; // 크기가 없던 옛 옆방은 예전 기본 8칸
          if (from >= ROOM_SIZE) return room;
          changed = true;
          return { ...room, size: ROOM_SIZE, items: Array.isArray(room.items) ? growRoomItems(room.items as Placement[], from, ROOM_SIZE) : room.items };
        });
        if (changed) { await conn.query("UPDATE user_rooms SET extra_rooms = ? WHERE user_id = ?", [JSON.stringify(fixed), r.user_id]); grown++; }
      }
    }
    await conn.commit();
    console.log(`[db] 방 기본 10×10: 넓히기 환불 ${refundPeople}명 · ${refundTotal}P, 방 크기 정리 ${grown}건`);
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error("[db] 방 기본 10×10 환불 실패 (다음 실행 때 다시 시도)", err);
  } finally {
    conn.release();
  }
}

// 경품뽑기에서 받은 가챠권 3배 (2026-12-04, 한 번만)
// - 그때까지 경품뽑기(source 'lottery')로 받은 가챠권 장수 × 2 만큼 새 가챠권(source 'lottery_x3')을 더 넣어 준다 → 합계 3배.
//   이미 쓴 것도 받은 장수에 센다. 앞으로 경품뽑기 5등은 그대로 1장.
async function lotteryCouponTriple(pool: mysql.Pool): Promise<void> {
  const NAME = "gacha_lottery_coupon_x3_2026_12";
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [ins] = await conn.query("INSERT IGNORE INTO app_migrations (name) VALUES (?)", [NAME]) as [any, unknown];
    if (!ins.affectedRows) { await conn.rollback(); return; } // 이미 함
    const [rows] = await conn.query(
      "SELECT user_id, MAX(member_id) AS member_id, COUNT(*) AS n FROM gacha_coupons WHERE source = 'lottery' GROUP BY user_id"
    ) as [any[], unknown];
    let people = 0, total = 0;
    for (const r of rows) {
      const add = Number(r.n) * 2;
      for (let i = 0; i < add; i++) {
        await conn.query("INSERT INTO gacha_coupons (user_id, member_id, source) VALUES (?, ?, 'lottery_x3')", [r.user_id, r.member_id ?? null]);
      }
      people++; total += add;
    }
    await conn.commit();
    console.log(`[db] 경품 가챠권 3배: ${people}명에게 ${total}장 추가`);
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error("[db] 경품 가챠권 3배 실패 (다음 실행 때 다시 시도)", err);
  } finally {
    conn.release();
  }
}

// 최초 실행 시 로그인할 계정이 하나도 없으면 기본 운영진 계정을 만들어 둔다.
// 운영자는 이후 반드시 비밀번호를 변경해야 한다.
async function seedDefaultAdmin(pool: mysql.Pool): Promise<void> {
  const [rows] = await pool.query("SELECT COUNT(*) AS c FROM users");
  const count = (rows as any[])[0].c;
  if (count > 0) return;
  const defaultPassword = process.env.DEFAULT_ADMIN_PASSWORD || "1234";
  if (!process.env.DEFAULT_ADMIN_PASSWORD) {
    console.warn("[db] DEFAULT_ADMIN_PASSWORD 환경변수가 설정되지 않았습니다. 기본값 '1234'를 사용합니다. 반드시 변경하세요.");
  }
  await pool.query(
    "INSERT INTO users (username, password, nickname, role) VALUES (?, ?, ?, 'admin')",
    ["admin", hashPassword(defaultPassword), "운영진"]
  );
  console.log(
    `[db] 기본 운영진 계정이 생성되었습니다. (아이디: admin / 비밀번호: ${defaultPassword}) 로그인 후 비밀번호를 변경하세요.`
  );
}

// 라이어 게임 기본 주제 넣기 (한 번만): 예전에 코드에 있던 LIAR_WORDS 를 DB로 옮긴다.
// 운영진이 주제를 다 지워도 다시 생기지 않도록 app_migrations 로 한 번만 돈다.
async function seedLiarTopics(pool: mysql.Pool): Promise<void> {
  const NAME = "liar_topics_seed_2026_12";
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [ins] = await conn.query("INSERT IGNORE INTO app_migrations (name) VALUES (?)", [NAME]) as [any, unknown];
    if (!ins.affectedRows) { await conn.rollback(); return; } // 이미 함
    let order = 0;
    for (const [topic, words] of Object.entries(LIAR_WORDS)) {
      order += 10;
      await conn.query("INSERT IGNORE INTO liar_topics (name, sort_order) VALUES (?, ?)", [topic, order]);
      const [[row]] = await conn.query("SELECT id FROM liar_topics WHERE name = ?", [topic]) as [any[], unknown];
      if (!row) continue;
      for (const w of words) await conn.query("INSERT IGNORE INTO liar_words (topic_id, word) VALUES (?, ?)", [row.id, w]);
    }
    await conn.commit();
    console.log("[db] 라이어 게임 기본 주제를 DB에 넣었습니다.");
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}

// 라이어 게임 주제 · 제시어 추가 (한 번만, 2026-12-07): lib/liarTopicSeed.ts
// - 없는 주제는 맨 뒤에 새로 만들고, 있는 주제(이름이 같으면)에는 없는 제시어만 더한다.
async function seedLiarTopicsMore(pool: mysql.Pool): Promise<void> {
  const NAME = "liar_topics_more_2026_12_07";
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [ins] = await conn.query("INSERT IGNORE INTO app_migrations (name) VALUES (?)", [NAME]) as [any, unknown];
    if (!ins.affectedRows) { await conn.rollback(); return; } // 이미 함
    const [[mx]] = await conn.query("SELECT COALESCE(MAX(sort_order), 0) AS m FROM liar_topics") as [any[], unknown];
    let order = Number(mx?.m ?? 0);
    let added = 0;
    for (const [topic, words] of Object.entries(LIAR_EXTRA_TOPICS)) {
      const [[found]] = await conn.query("SELECT id FROM liar_topics WHERE name = ?", [topic]) as [any[], unknown];
      let topicId = found?.id as number | undefined;
      if (!topicId) {
        order += 10;
        const [res] = await conn.query("INSERT INTO liar_topics (name, sort_order) VALUES (?, ?)", [topic, order]) as [any, unknown];
        topicId = res.insertId as number;
      }
      for (const w of words) {
        const [r] = await conn.query("INSERT IGNORE INTO liar_words (topic_id, word) VALUES (?, ?)", [topicId, w]) as [any, unknown];
        added += r.affectedRows ? 1 : 0;
      }
    }
    await conn.commit();
    console.log(`[db] 라이어 게임 주제 · 제시어 추가: 제시어 ${added}개`);
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}

// 솔랭 티어 기반으로 scrim_ratings 초기값 세팅 (이미 있는 행은 건드리지 않음)
async function seedScrimRatings(pool: mysql.Pool): Promise<void> {
  const [accRows] = await pool.query(
    `SELECT member_id, solo_tier, is_main FROM accounts ORDER BY is_main DESC, id ASC`
  ) as [any[], any];
  const tierMap = new Map<number, string | null>();
  for (const r of accRows) {
    if (!tierMap.has(r.member_id)) tierMap.set(r.member_id, r.solo_tier ?? null);
  }
  for (const [memberId, tier] of tierMap) {
    const mmr = soloTierToNewMemberMmr(tier);
    await pool.query(
      `INSERT IGNORE INTO scrim_ratings (member_id, mmr) VALUES (?, ?)`,
      [memberId, mmr]
    );
  }
}

async function seedScrimOnlyAccount(pool: mysql.Pool): Promise<void> {
  const [rows] = await pool.query("SELECT COUNT(*) AS c FROM users WHERE username = '또간집'") as any[];
  if (rows[0].c > 0) return;
  const scrimPassword = process.env.SCRIM_ONLY_PASSWORD;
  if (!scrimPassword) {
    console.warn("[db] SCRIM_ONLY_PASSWORD 환경변수가 설정되지 않았습니다. 내전 전용 계정을 생성하지 않습니다.");
    return;
  }
  await pool.query(
    "INSERT INTO users (username, password, nickname, role, scrim_only) VALUES (?, ?, ?, 'member', 1)",
    ["또간집", hashPassword(scrimPassword), "내전관람"]
  );
  console.log(`[db] 내전 전용 계정 생성됨. (아이디: 또간집)`);
}
