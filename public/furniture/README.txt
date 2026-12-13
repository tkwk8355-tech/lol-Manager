방꾸미기 가구 그림 (PNG)
=========================

이 폴더의 PNG가 방꾸미기 바닥 가구 · 러그 그림입니다.
같은 이름으로 덮어쓰면 그 그림이 바로 쓰입니다. PNG를 지우면 roomArt.ts의 코드 그림으로 돌아갑니다.
(벽지 · 바닥재 · 벽 장식 PNG는 public/wallpaper · public/flooring · public/walldeco 폴더. 출구 발판 · 문은 코드 그림 그대로입니다.)

파일 이름
---------
  {가구 key}_0.png  기본 방향 (필수)
  {가구 key}_1.png  오른쪽으로 돌린 방향 (없으면 _0을 좌우 반전)
  {가구 key}_2.png  뒤로 돌린 방향 = 벽 쪽을 봄 (없으면 _0)
  {가구 key}_3.png  왼쪽으로 돌린 방향 (없으면 _2를 좌우 반전, 그것도 없으면 _0 반전)
  좌우 반전을 쓰면 그늘 방향도 뒤집히니, 신경 쓰이면 _1 · _3도 그려 주세요.

그리는 규칙 (2배 크기)
---------------------
1. 각도: 방과 같은 2:1 아이소메트릭. 바닥 한 칸 = 가로 128px × 세로 64px 마름모, 높이 1칸 = 64px.
2. 그림 폭: (가로칸 + 깊이칸) × 64 + 32 px. 높이는 자유 (위로 넉넉하게).
3. 위치: 가구가 차지하는 바닥 마름모의
   - 왼쪽 꼭짓점이 그림 왼쪽 끝에서 16px 안쪽,
   - 오른쪽 꼭짓점이 그림 오른쪽 끝에서 16px 안쪽,
   - 아래 꼭짓점이 그림 아래 끝에서 16px 위.
   (16px 여백에는 그림자 · 삐져나온 장식을 그려도 됩니다.)
4. 배경은 투명.
5. 가장 쉬운 방법: 지금 있는 PNG를 열어서 그 위에 덧그리면 크기 · 위치가 그대로 맞습니다.
6. _1 · _3 (옆으로 돌린 방향)은 가로칸과 깊이칸이 바뀐 마름모입니다. 폭은 같습니다.

가구 목록 (key · 이름 · 칸 · 그림 폭)
-------------------------------------
  bed          포근한 침대         2x3   폭 352px
  desk         책상             2x1   폭 224px
  chair        의자             1x1   폭 160px
  plant        화분             1x1   폭 160px
  sofa         소파             2x1   폭 224px
  armchair     1인 소파          1x1   폭 160px
  lowtable     좌식 테이블         2x1   폭 224px
  bookshelf    책장             1x1   폭 160px
  dresser      서랍장            2x1   폭 224px
  wardrobe     옷장             2x1   폭 224px
  fridge       냉장고            1x1   폭 160px
  counter      주방 싱크대         2x1   폭 224px
  tv           TV             2x1   폭 224px
  gamingpc     게이밍 데스크        2x1   폭 224px
  arcade       오락기            1x1   폭 160px
  floorlamp    스탠드 조명         1x1   폭 160px
  cushion      방석             1x1   폭 160px
  cat          고양이            1x1   폭 160px
  dog          강아지            1x1   폭 160px
  nightstand   협탁             1x1   폭 160px
  stool        스툴             1x1   폭 160px
  beanbag      빈백             1x1   폭 160px
  teddy        곰인형            1x1   폭 160px
  cactus       선인장            1x1   폭 160px
  monstera     몬스테라           1x1   폭 160px
  speaker      스피커            1x1   폭 160px
  guitar       기타             1x1   폭 160px
  washer       세탁기            1x1   폭 160px
  washer_black 블랙 세탁기         1x1   폭 160px
  slipper_pink   핑크 토끼 슬리퍼   1x1   폭 160px  (그림은 0.6칸 크기로 칸 가운데)
  slipper_white  화이트 토끼 슬리퍼  1x1   폭 160px  (그림은 0.6칸 크기로 칸 가운데)
  slipper_black  블랙 토끼 슬리퍼   1x1   폭 160px  (그림은 0.6칸 크기로 칸 가운데)
  slipper_yellow 옐로 토끼 슬리퍼   1x1   폭 160px  (그림은 0.6칸 크기로 칸 가운데)
  cart           쇼핑 카트        1x1   폭 160px  (그림은 0.8칸 크기로 칸 가운데)
  diningtable  식탁             2x2   폭 288px
  aquarium     어항             2x1   폭 224px
  aquarium_h   한교동 어항         2x1   폭 224px
  cabinet_h    한교동 수납장        2x1   폭 224px
  doll_h       한교동 인형         1x1   폭 160px
  scarf_doll_h 한교동 목도리 인형     1x1   폭 160px
  sofa_h       한교동 소파         2x1   폭 224px
  armchair_h   한교동 1인 소파      1x1   폭 160px
  bed_h        한교동 침대         2x3   폭 352px
  wardrobe_h   한교동 옷장         2x1   폭 224px
  desk_blue_t    블루 왕자 게이밍 데스크    2x1   폭 224px
  chair_blue_t   블루 왕자 의자         1x1   폭 160px
  sofa_blue_t    블루 왕자 소파         2x1   폭 224px
  lamp_blue_t    블루 왕자 스탠드        1x1   폭 160px
  doll_blue_t    블루 왕자 인형         1x1   폭 160px
  bed_blue_t     블루 왕자 침대         2x3   폭 352px
  desk_pink_t    핑크 공주 게이밍 데스크    2x1   폭 224px
  chair_pink_t   핑크 공주 게이밍 의자     1x1   폭 160px
  bed_pink_t     핑크 공주 침대         2x3   폭 352px
  doll_pink_t    핑크 공주 인형         1x1   폭 160px
  cushion_pink_t 핑크 공주 쿠션         1x1   폭 160px
  chair_geng_l   젠지 게이밍 의자        1x1   폭 160px
  desk_geng_l    젠지 게이밍 데스크       2x1   폭 224px
  flag_geng_l    젠지 깃발            1x1   폭 160px
  chair_hle_l    한화생명 게이밍 의자      1x1   폭 160px
  desk_hle_l     한화생명 게이밍 데스크     2x1   폭 224px
  flag_hle_l     한화생명 깃발          1x1   폭 160px
  chair_t1_l     T1 게이밍 의자        1x1   폭 160px
  desk_t1_l      T1 게이밍 데스크       2x1   폭 224px
  flag_t1_l      T1 깃발            1x1   폭 160px
  armchair_g   민트 우드 1인 소파    1x1   폭 160px
  bed_g        민트 우드 침대       2x3   폭 352px
  vanity_g     민트 우드 화장대      2x1   폭 224px
  nightstand_g 민트 우드 협탁       1x1   폭 160px
  dresser_g    민트 우드 서랍장      2x1   폭 224px
  floorlamp_g  민트 우드 스탠드      1x1   폭 160px
  wardrobe_g   민트 우드 옷장       2x1   폭 224px
  armchair_b   보노메종 1인 소파     1x1   폭 160px
  bed_b        보노메종 침대        2x3   폭 352px
  cabinet_b    보노메종 장식장       2x1   폭 224px
  chair_b      보노메종 의자        1x1   폭 160px
  desk_b       보노메종 책상        2x1   폭 224px
  easel_b      보노메종 꽃 액자 이젤   1x1   폭 160px
  vanity_b     보노메종 화장대       2x1   폭 224px
  vending      자판기            1x1   폭 160px
  trophy       우승 트로피         1x1   폭 160px
  piano        피아노            2x1   폭 224px
  xmastree     크리스마스 트리       1x1   폭 160px
  rug          네모 러그          2x3   폭 352px
  roundrug     동그라미 러그        2x2   폭 288px
  heartrug     하트 러그          2x2   폭 288px
  striperug    줄무늬 러그         3x2   폭 352px

가챠 가구 (collabor 폴더)
----------------------
콜라보 가구(이름 끝 _h 한교동, _t 블루 왕자 · 핑크 공주)는 public/furniture/collabor/ 폴더에 있습니다 (예: collabor/bed_h_0.png).
가챠샵 "콜라보 가구 뽑기"에서 뽑은 만큼만 쓸 수 있고, 무료 2개 · 상점 구매가 없습니다.
새 콜라보 가구: CATALOG에 gacha: "collabor"를 붙여 추가하고 그림은 collabor 폴더에 넣으면 뽑기에 자동으로 들어갑니다.
(루트에 남은 *_h_*.png는 옛 복사본이라 쓰이지 않습니다.)

가챠 가구 (lck 폴더)
------------------
이름 끝이 _l인 LCK 팀 가구(젠지 · 한화생명 · T1)는 public/furniture/lck/ 폴더에 있습니다 (예: lck/desk_t1_l_0.png).
가챠샵 "LCK 가구 뽑기"에서만 나옵니다. 새 LCK 가구: CATALOG에 gacha: "lck"를 붙이고 그림은 lck 폴더에.

가챠 가구 (dolls 폴더)
-------------------
인형 뽑기용 인형은 public/furniture/dolls/ 폴더에 넣고 CATALOG에 gacha: "dolls"를 붙여 추가합니다.
이름 끝이 _d인 인형: soraka_d · heimerdinger_d · lux_d · lulu_d · twitch_d · teemo_d · doghouse_d (예: dolls/lux_d_0.png).
롤 챔피언 인형(2026-12-04 추가): yuumi_d · xayah_d · missfortune_d · nidalee_d · ezreal_d · zoe_d · pantheon_d · jhin_d · zac_d · ziggs_d ·
  alistar_d · gangplank_d · graves_d · seraphine_d · ivern_d · amumu_d · illaoi_d · annie_d · tibbers_d
인형은 전부 0.6 × 0.6칸(CATALOG w · d = 0.6)입니다. 그림은 1 × 1칸 규격(폭 160px)에 인형을 0.6배 크기로 칸 가운데에 그리면,
방에서는 그 그림을 0.6칸 자리 한가운데에 맞춰 놓습니다.
dolls 인형이 하나도 없으면 가챠샵 "인형 뽑기"는 '패치 예정'으로 잠겨 있고, 하나라도 추가하면 자동으로 열립니다.

가챠 가구 (gagu 폴더)
------------------
이름 끝이 _g인 민트 우드 가구 · _b인 보노메종 가구는 public/furniture/gagu/ 폴더에 있습니다 (예: gagu/bed_g_0.png).
가챠샵 "가구 뽑기"에서 뽑은 만큼만 쓸 수 있고, 무료 2개 · 상점 구매가 없습니다.
새 가구: CATALOG에 gacha: "gagu"를 붙여 추가하고 그림은 gagu 폴더에 넣으면 가구 뽑기에 자동으로 들어갑니다.

새 가구 추가
-----------
lib/roomShared.ts CATALOG에 항목을 추가하고, 이 폴더에 {key}_0.png를 넣으면 됩니다.
(roomArt.ts 코드 그림은 없어도 됩니다.)
