/**
 * Launch audit search cases: prior 150 (A–M) + 150 new (N–AA).
 * Measurement only — do not commit.
 */
import { AUDIT_CASES, type AuditCase } from "./audit-admin-search-cases.mts";

export type { AuditCase };

/** Extra 150 cases for MapLibre launch audit. */
export const LAUNCH_EXTRA_CASES: AuditCase[] = [
  // N 동네 소상점(간판) — 12
  { q: "망원동 지구샵", type: "N", regions: ["망원", "마포"] },
  { q: "연남동 연남방앗간", type: "N", regions: ["연남", "마포"] },
  { q: "성수동 어니언", type: "N", regions: ["성수", "성동"] },
  { q: "이태원 네네치킨", type: "N", regions: ["이태원", "용산"] },
  { q: "합정 어반플랜트", type: "N", regions: ["합정", "마포"] },
  { q: "상수동 카페노티드", type: "N", regions: ["상수", "마포"] },
  { q: "서촌 대성집", type: "N", regions: ["종로", "서촌", "체부"] },
  { q: "을지로 노포", type: "N", regions: ["중구", "을지"] },
  { q: "광장시장 마약김밥", type: "N", regions: ["종로"] },
  { q: "전포동 카페", type: "N", regions: ["부산", "전포", "부산진"] },
  { q: "해방촌 맛집", type: "N", regions: ["용산", "후암", "해방"] },
  { q: "망원시장 김치", type: "N", regions: ["망원", "마포"] },

  // O 최근 오픈·핀맵성 — 10
  { q: "성수 팝업스토어", type: "O", regions: ["성수", "성동"] },
  { q: "성수 팝업", type: "O", regions: ["성수", "성동"] },
  { q: "더현대 서울 팝업", type: "O", regions: ["여의", "영등포"] },
  { q: "잠실 팝업", type: "O", regions: ["잠실", "송파"] },
  { q: "홍대 플리마켓", type: "O", regions: ["마포", "서교"] },
  { q: "성수 쇼룸", type: "O", regions: ["성수", "성동"] },
  { q: "한남 팝업", type: "O", regions: ["한남", "용산"] },
  { q: "성수 카페 신상", type: "O", regions: ["성수", "성동"] },
  { q: "연남 신상카페", type: "O", regions: ["연남", "마포"] },
  { q: "강남 팝업카페", type: "O", regions: ["강남"] },

  // P 공원·산·해변 — 12
  { q: "남산공원", type: "P", regions: ["용산", "중구", "남산"] },
  { q: "서울숲", type: "P", regions: ["성동", "서울숲"] },
  { q: "북한산", type: "P", regions: ["은평", "종로", "도봉", "강북"] },
  { q: "한라산", type: "P", regions: ["제주"] },
  { q: "설악산", type: "P", regions: ["속초", "양양", "인제"] },
  { q: "해운대해수욕장", type: "P", regions: ["해운대", "부산"] },
  { q: "협재해수욕장", type: "P", regions: ["제주", "한림", "협재"] },
  { q: "광안리해수욕장", type: "P", regions: ["수영", "부산", "광안"] },
  { q: "여의도한강공원", type: "P", regions: ["영등포", "여의"] },
  { q: "올림픽공원", type: "P", regions: ["송파", "방이"] },
  { q: "한강공원 반포", type: "P", regions: ["서초", "반포"] },
  { q: "다대포해수욕장", type: "P", regions: ["사하", "부산", "다대"] },

  // Q 병원·약국·학교·관공서 — 12
  { q: "서울대학교병원", type: "Q", regions: ["종로", "연건"] },
  { q: "세브란스병원", type: "Q", regions: ["서대문", "신촌"] },
  { q: "아산병원", type: "Q", regions: ["송파", "풍납"] },
  { q: "망원동 약국", type: "Q", regions: ["망원", "마포"] },
  { q: "온누리약국 홍대", type: "Q", regions: ["마포", "서교"] },
  { q: "서울시청", type: "Q", regions: ["중구", "태평"] },
  { q: "강남구청", type: "Q", regions: ["강남"] },
  { q: "마포구청", type: "Q", regions: ["마포"] },
  { q: "대치동 학원", type: "Q", regions: ["강남", "대치"] },
  { q: "서울고등학교", type: "Q", regions: ["서초", "방배", "반포"] },
  { q: "망원초등학교", type: "Q", regions: ["망원", "마포"] },
  { q: "종로경찰서", type: "Q", regions: ["종로"] },

  // R 아파트·오피스텔·건물명 — 12
  { q: "잠실 롯데월드타워", type: "R", regions: ["송파", "잠실"] },
  { q: "타워팰리스", type: "R", regions: ["강남", "도곡"] },
  { q: "래미안 대치팰리스", type: "R", regions: ["강남", "대치"] },
  { q: "아크로리버파크", type: "R", regions: ["서초", "반포"] },
  { q: "여의도 파크원", type: "R", regions: ["영등포", "여의"] },
  { q: "성수 트리마제", type: "R", regions: ["성수", "성동"] },
  { q: "해운대 아이파크", type: "R", regions: ["해운대", "부산"] },
  { q: "마포 래미안푸르지오", type: "R", regions: ["마포"] },
  { q: "강남 테헤란로 빌딩", type: "R", regions: ["강남"] },
  { q: "을지로 페럼타워", type: "R", regions: ["중구", "을지"] },
  { q: "광화문 디타워", type: "R", regions: ["종로", "중구"] },
  { q: "판교 알파돔타워", type: "R", regions: ["성남", "분당", "판교"] },

  // S 대학·캠퍼스 — 10
  { q: "서울대학교", type: "S", regions: ["관악", "관악구"] },
  { q: "연세대학교", type: "S", regions: ["서대문", "신촌"] },
  { q: "고려대학교", type: "S", regions: ["성북", "안암"] },
  { q: "홍익대학교", type: "S", regions: ["마포", "상수", "서교"] },
  { q: "이화여자대학교", type: "S", regions: ["서대문", "대현"] },
  { q: "카이스트", type: "S", regions: ["대전", "유성"] },
  { q: "부산대학교", type: "S", regions: ["부산", "금정"] },
  { q: "제주대학교", type: "S", regions: ["제주"] },
  { q: "성균관대학교 자연과학캠퍼스", type: "S", regions: ["수원", "장안"] },
  { q: "한양대학교", type: "S", regions: ["성동", "왕십리", "행당"] },

  // T 시장·골목 — 10
  { q: "망원시장", type: "T", regions: ["망원", "마포"] },
  { q: "광장시장", type: "T", regions: ["종로"] },
  { q: "남대문시장", type: "T", regions: ["중구", "남대문"] },
  { q: "동대문시장", type: "T", regions: ["중구", "종로", "동대문"] },
  { q: "통인시장", type: "T", regions: ["종로", "서촌", "통인"] },
  { q: "연무장길", type: "T", regions: ["성수", "성동"] },
  { q: "경리단길", type: "T", regions: ["용산", "이태원"] },
  { q: "황리단길", type: "T", regions: ["경주"] },
  { q: "해리단길", type: "T", regions: ["부산", "해운대", "중동"] },
  { q: "전포카페거리", type: "T", regions: ["부산", "전포", "부산진"] },

  // U 전국 시·군 + 업종 — 12
  { q: "춘천 닭갈비", type: "U", regions: ["춘천"] },
  { q: "안동 찜닭", type: "U", regions: ["안동"] },
  { q: "통영 굴", type: "U", regions: ["통영"] },
  { q: "여수 갓김치", type: "U", regions: ["여수"] },
  { q: "포항 과메기", type: "U", regions: ["포항"] },
  { q: "군산 짜장", type: "U", regions: ["군산"] },
  { q: "담양 떡갈비", type: "U", regions: ["담양"] },
  { q: "보성 녹차", type: "U", regions: ["보성"] },
  { q: "거제 해금강", type: "U", regions: ["거제"] },
  { q: "양양 서피비치", type: "U", regions: ["양양"] },
  { q: "가평 펜션", type: "U", regions: ["가평"] },
  { q: "태안 해변", type: "U", regions: ["태안"] },

  // V 행사·팝업 — 8
  { q: "서울라이트", type: "V" },
  { q: "코엑스 전시", type: "V", regions: ["강남", "삼성"] },
  { q: "디큐브시티 팝업", type: "V", regions: ["구로", "신도림"] },
  { q: "성수 페스티벌", type: "V", regions: ["성수", "성동"] },
  { q: "한강 불꽃축제", type: "V", regions: ["영등포", "여의", "서초"] },
  { q: "부산 불꽃축제", type: "V", regions: ["부산"] },
  { q: "제주 올레시장", type: "V", regions: ["제주"] },
  { q: "명동 크리스마스 마켓", type: "V", regions: ["중구", "명동"] },

  // W 숫자 주소 일부 — 10
  { q: "망원동 4", type: "W", regions: ["망원", "마포"] },
  { q: "강남대로 39", type: "W", regions: ["강남", "서초"] },
  { q: "테헤란로 1", type: "W", regions: ["강남"] },
  { q: "을지로 3", type: "W", regions: ["중구", "을지"] },
  { q: "세종대로 1", type: "W", regions: ["종로", "중구"] },
  { q: "해운대해변로 2", type: "W", regions: ["해운대", "부산"] },
  { q: "성수동 1", type: "W", regions: ["성수", "성동"] },
  { q: "연남동 2", type: "W", regions: ["연남", "마포"] },
  { q: "서교동 5", type: "W", regions: ["마포", "서교"] },
  { q: "우동 1", type: "W", regions: ["해운대", "부산", "우동"] },

  // X 한 글자·두 글자 — 12
  { q: "밥", type: "X" },
  { q: "국", type: "X" },
  { q: "카", type: "X" },
  { q: "빵", type: "X" },
  { q: "술", type: "X" },
  { q: "역", type: "X" },
  { q: "산", type: "X" },
  { q: "카페", type: "X" },
  { q: "병원", type: "X" },
  { q: "학교", type: "X" },
  { q: "시장", type: "X" },
  { q: "공원", type: "X" },

  // Y 초성 — 8
  { q: "ㅅㅌㅂㅅ", type: "Y" },
  { q: "ㅁㅋㄷㄴㄷ", type: "Y" },
  { q: "ㄱㅂㄱ", type: "Y" },
  { q: "ㅎㄷ", type: "Y" },
  { q: "ㄱㄴㅇ", type: "Y" },
  { q: "ㅇㄴㅇ", type: "Y" },
  { q: "ㅂㅂㅌ", type: "Y" },
  { q: "ㅋㅍ", type: "Y" },

  // Z 영어 대소문자·띄어쓰기 — 12
  { q: "STARBUCKS", type: "Z" },
  { q: "Star Bucks", type: "Z" },
  { q: "star bucks", type: "Z" },
  { q: "BlueBottle", type: "Z" },
  { q: "BLUE BOTTLE", type: "Z" },
  { q: "Mc Donalds", type: "Z" },
  { q: "MCDONALD", type: "Z" },
  { q: "OliveYoung", type: "Z" },
  { q: "OLIVE YOUNG", type: "Z" },
  { q: "Lotte World", type: "Z" },
  { q: "COEX Mall", type: "Z" },
  { q: "Gangnam Station", type: "Z" },

  // AA 해외 지명 — 10
  { q: "도쿄", type: "AA" },
  { q: "오사카", type: "AA" },
  { q: "뉴욕", type: "AA" },
  { q: "파리", type: "AA" },
  { q: "런던", type: "AA" },
  { q: "방콕", type: "AA" },
  { q: "타이베이", type: "AA" },
  { q: "싱가포르", type: "AA" },
  { q: "상하이", type: "AA" },
  { q: "로스앤젤레스", type: "AA" },
];

export const LAUNCH_AUDIT_CASES: AuditCase[] = [...AUDIT_CASES, ...LAUNCH_EXTRA_CASES];
