/**
 * Admin map-search audit cases (~150). Measurement only — do not commit.
 * Types A–M as specified in the search quality audit brief.
 */
export type AuditCase = {
  q: string;
  type: string;
  /** Region tokens that should appear in top-1 address when set. */
  regions?: string[];
  /** Type M: PASS when PindMap returns 0 hits. */
  expectEmpty?: boolean;
};

export const AUDIT_CASES: AuditCase[] = [
  // A 지역+가게이름 (지역 앞·중간·뒤) — 12
  { q: "대부도 석화구이 소머리국밥", type: "A", regions: ["대부도", "안산", "단원"] },
  { q: "성수 카페 어니언", type: "A", regions: ["성수", "성동"] },
  { q: "제주 협재 카페", type: "A", regions: ["협재", "제주", "한림"] },
  { q: "부산 해운대 돼지국밥", type: "A", regions: ["해운대", "부산"] },
  { q: "강릉 초당 순두부", type: "A", regions: ["초당", "강릉"] },
  { q: "전주 한옥마을 비빔밥", type: "A", regions: ["전주", "완산"] },
  { q: "경주 황리단길 카페", type: "A", regions: ["경주", "황남", "황리"] },
  { q: "속초 중앙시장 닭강정", type: "A", regions: ["속초"] },
  { q: "여수 낭만포차", type: "A", regions: ["여수"] },
  { q: "카페 어니언 성수", type: "A", regions: ["성수", "성동"] }, // 지역 뒤
  { q: "소머리국밥 대부도", type: "A", regions: ["대부도", "안산", "단원"] }, // 지역 뒤 (K와 겹치지만 A 샘플)
  { q: "망원 지구샵", type: "A", regions: ["망원", "마포"] },

  // B 지역+업종 — 12
  { q: "성수 카페", type: "B", regions: ["성수", "성동"] },
  { q: "해운대 횟집", type: "B", regions: ["해운대", "부산"] },
  { q: "연남동 술집", type: "B", regions: ["연남", "마포"] },
  { q: "홍대 베이커리", type: "B", regions: ["마포", "서교", "동교"] },
  { q: "강남 고깃집", type: "B", regions: ["강남"] },
  { q: "제주 흑돼지", type: "B", regions: ["제주"] },
  { q: "부산 밀면", type: "B", regions: ["부산"] },
  { q: "이태원 브런치", type: "B", regions: ["용산", "이태원", "한남"] },
  { q: "판교 맛집", type: "B", regions: ["판교", "성남", "분당"] },
  { q: "광안리 카페", type: "B", regions: ["광안", "수영", "부산"] },
  { q: "남포동 횟집", type: "B", regions: ["중구", "부산", "남포"] },
  { q: "서촌 한정식", type: "B", regions: ["종로", "서촌", "통인", "필운"] },

  // C 체인+지점 — 12
  { q: "스타벅스 강남역점", type: "C", regions: ["강남"] },
  { q: "메가커피 망원", type: "C", regions: ["망원", "마포"] },
  { q: "이디야 홍대", type: "C", regions: ["마포", "서교", "동교"] },
  { q: "투썸플레이스 합정", type: "C", regions: ["합정", "마포"] },
  { q: "빽다방 성수", type: "C", regions: ["성수", "성동"] },
  { q: "컴포즈커피 연남", type: "C", regions: ["연남", "마포"] },
  { q: "스타벅스 제주공항", type: "C", regions: ["제주"] },
  { q: "파리바게뜨 해운대", type: "C", regions: ["해운대", "부산"] },
  { q: "CU 망원역점", type: "C", regions: ["망원", "마포"] },
  { q: "올리브영 강남", type: "C", regions: ["강남"] },
  { q: "맥도날드 홍대", type: "C", regions: ["마포", "서교"] },
  { q: "배스킨라빈스 잠실", type: "C", regions: ["잠실", "송파"] },

  // D 붙여쓰기·띄어쓰기 — 12
  { q: "망원동카페", type: "D" },
  { q: "망원동 카페", type: "D", regions: ["망원", "마포"] },
  { q: "성수동카페", type: "D" },
  { q: "성수 동 카페", type: "D", regions: ["성수", "성동"] },
  { q: "강남역스타벅스", type: "D" },
  { q: "강남역 스타벅스", type: "D", regions: ["강남"] },
  { q: "해운대해수욕장", type: "D" },
  { q: "해운대 해수욕장", type: "D", regions: ["해운대", "부산"] },
  { q: "북촌한옥마을", type: "D" },
  { q: "북촌 한옥 마을", type: "D", regions: ["종로", "북촌", "가회", "삼청"] },
  { q: "남산서울타워", type: "D" },
  { q: "남산 서울 타워", type: "D", regions: ["용산", "중구", "남산"] },

  // E 오타·한 글자 차이 — 12
  { q: "스타벅수", type: "E" },
  { q: "스타벅스", type: "E" },
  { q: "경복구", type: "E" },
  { q: "경복궁", type: "E" },
  { q: "이디야커피", type: "E" },
  { q: "빽다방", type: "E" },
  { q: "빽다밤", type: "E" },
  { q: "코엑수", type: "E" },
  { q: "광화문", type: "E" },
  { q: "광화뭉", type: "E" },
  { q: "해운대", type: "E" },
  { q: "해운데", type: "E" },

  // F 영어·한영 혼용 — 12
  { q: "starbucks", type: "F" },
  { q: "Starbucks Gangnam", type: "F" },
  { q: "블루보틀 성수", type: "F", regions: ["성수", "성동"] },
  { q: "blue bottle seongsu", type: "F", regions: ["성수", "성동"] },
  { q: "McDonald's 홍대", type: "F", regions: ["마포", "서교"] },
  { q: "olive young", type: "F" },
  { q: "LOTTE WORLD", type: "F" },
  { q: "cafe onion", type: "F" },
  { q: "TWOSOME PLACE", type: "F" },
  { q: "mega coffee", type: "F" },
  { q: "CU convenience", type: "F" },
  { q: "gyeongbokgung", type: "F" },

  // G 줄임말·별칭 — 12
  { q: "홍대", type: "G", regions: ["마포", "서교", "동교"] },
  { q: "강남역", type: "G", regions: ["강남"] },
  { q: "서울숲", type: "G", regions: ["성동", "서울숲"] },
  { q: "롯데월드몰", type: "G", regions: ["송파", "잠실"] },
  { q: "코엑스", type: "G", regions: ["강남", "삼성"] },
  { q: "남산타워", type: "G", regions: ["용산", "중구", "남산"] },
  { q: "경복궁", type: "G", regions: ["종로", "사직", "세종"] },
  { q: "가로수길", type: "G", regions: ["강남", "신사"] },
  { q: "광장시장", type: "G", regions: ["종로", "예지", "종로"] },
  { q: "동대문", type: "G", regions: ["중구", "종로", "동대문"] },
  { q: "여의도", type: "G", regions: ["영등포", "여의"] },
  { q: "이태원", type: "G", regions: ["용산", "이태원"] },

  // H 도로명·지번 — 12
  { q: "망원로4길 3", type: "H", regions: ["마포", "망원"] },
  { q: "세종대로 175", type: "H", regions: ["종로", "중구", "세종"] },
  { q: "테헤란로 152", type: "H", regions: ["강남"] },
  { q: "해운대해변로 264", type: "H", regions: ["해운대", "부산"] },
  { q: "연세로 50", type: "H", regions: ["서대문", "신촌"] },
  { q: "망원동 413-5", type: "H", regions: ["마포", "망원"] },
  { q: "서교동 395-166", type: "H", regions: ["마포", "서교"] },
  { q: "성수동2가 300-4", type: "H", regions: ["성동", "성수"] },
  { q: "제주특별자치도 제주시 첨단로 242", type: "H", regions: ["제주"] },
  { q: "부산광역시 해운대구 우동 1413", type: "H", regions: ["해운대", "부산", "우동"] },
  { q: "강남대로 390", type: "H", regions: ["강남", "서초"] },
  { q: "을지로 66", type: "H", regions: ["중구", "을지"] },

  // I 역·랜드마크·관광지 — 12
  { q: "홍대입구역", type: "I", regions: ["마포"] },
  { q: "망원역", type: "I", regions: ["마포", "망원"] },
  { q: "강남역", type: "I", regions: ["강남"] },
  { q: "한강진", type: "I", regions: ["용산", "한남"] },
  { q: "경복궁", type: "I", regions: ["종로"] },
  { q: "남산서울타워", type: "I", regions: ["용산", "중구", "남산"] },
  { q: "북촌한옥마을", type: "I", regions: ["종로", "북촌", "가회"] },
  { q: "코엑스", type: "I", regions: ["강남", "삼성"] },
  { q: "롯데월드타워", type: "I", regions: ["송파", "잠실"] },
  { q: "성산일출봉", type: "I", regions: ["제주", "성산"] },
  { q: "해운대해수욕장", type: "I", regions: ["해운대", "부산"] },
  { q: "남이섬", type: "I", regions: ["가평", "춘천", "남이"] },

  // J 가게 이름 일부만 — 12
  { q: "어니언", type: "J" },
  { q: "지구샵", type: "J" },
  { q: "컴포즈", type: "J" },
  { q: "메가", type: "J" },
  { q: "투썸", type: "J" },
  { q: "빽", type: "J" },
  { q: "블루보틀", type: "J" },
  { q: "온더보더", type: "J" },
  { q: "교촌", type: "J" },
  { q: "BBQ", type: "J" },
  { q: "설빙", type: "J" },
  { q: "공차", type: "J" },

  // K 단어 순서 바뀜 — 10
  { q: "소머리국밥 대부도", type: "K", regions: ["대부도", "안산", "단원"] },
  { q: "카페 성수 어니언", type: "K", regions: ["성수", "성동"] },
  { q: "돼지국밥 해운대 부산", type: "K", regions: ["해운대", "부산"] },
  { q: "순두부 초당 강릉", type: "K", regions: ["초당", "강릉"] },
  { q: "스타벅스점 강남역", type: "K", regions: ["강남"] },
  { q: "횟집 해운대", type: "K", regions: ["해운대", "부산"] },
  { q: "타워 남산", type: "K", regions: ["용산", "중구", "남산"] },
  { q: "시장 광장", type: "K", regions: ["종로"] },
  { q: "카페 협재 제주", type: "K", regions: ["협재", "제주", "한림"] },
  { q: "국밥 부산 해운대", type: "K", regions: ["해운대", "부산"] },

  // L 숫자·특수문자 — 10
  { q: "17도씨", type: "L" },
  { q: "1984카페", type: "L" },
  { q: "카페 1984", type: "L" },
  { q: "24시 편의점", type: "L" },
  { q: "3대 국밥", type: "L" },
  { q: "A Twosome Place", type: "L" },
  { q: "BHC치킨", type: "L" },
  { q: "GS25", type: "L" },
  { q: "7-ELEVEN", type: "L" },
  { q: "카페&베이커리", type: "L" },

  // M 결과 없어야 정상 — 10
  { q: "asdfghjklzxcvbnm", type: "M", expectEmpty: true },
  { q: "존재하지않는상호명xyz123", type: "M", expectEmpty: true },
  { q: "qqqwwwrrrtttyyy", type: "M", expectEmpty: true },
  { q: "가나다라마바사아자차카타파하ㅋㅋ", type: "M", expectEmpty: true },
  { q: "zzzzzplacezzzzz", type: "M", expectEmpty: true },
  { q: "테스트전용상호없습니다", type: "M", expectEmpty: true },
  { q: "@@@###$$$", type: "M", expectEmpty: true },
  { q: "🦄🦄🦄", type: "M", expectEmpty: true },
  { q: "없음없음없음없음없음", type: "M", expectEmpty: true },
  { q: "xyxyxyxyxyxy", type: "M", expectEmpty: true },
];
