# 팟캐스트 기록

「출근길 딥다이브 15분」과 「출근길 5분 미국 시장」 에피소드 기록을 보여주는
읽기 전용 정적 페이지. 기록 추가/수정/삭제 버튼은 없고, 쓰기는 Google Sheets에서 한다.

## 구조

| 파일 | 역할 |
| --- | --- |
| `index.html` | 마스트헤드, 검색, 쇼별 필터 칩, 가장 최근 히어로, 월별 기록 목록의 뼈대 |
| `style.css` | 기존 Muse 공간 디자인(밝은 배경/남색 잉크/주황 강조, `prefers-color-scheme` 다크 모드, Noto Serif KR 제목) |
| `app.js` | 데이터 fetch, 쇼 분류, 필터·검색(AND), 히어로/월별 그룹 렌더링 |
| `config.js` | 데이터 주소 `DATA_URL` 설정 |

빌드 과정 없는 순수 HTML/CSS/JS라 정적 호스팅(GitHub Pages 등)에 그대로 올리면 된다.

## 데이터 원본

- 원본은 Google Sheets의 `episodes` 탭이다.
- Apps Script 웹앱이 읽기 전용 JSON으로 내보내고, 페이지는
  `DATA_URL + "?sheet=episodes"`를 fetch해 아래 형태의 배열을 받는다.

```json
[
  {
    "date": "YYYY-MM-DD",
    "title": "에피소드 제목",
    "summary": "주요내용 요약",
    "link": "https://open.spotify.com/episode/...",
    "show": "출근길 딥다이브 15분"
  }
]
```

### `episodes` 탭 열 구성

| 열 | 내용 |
| --- | --- |
| `date` | 방송 일자 (`YYYY-MM-DD` 권장. `2026.12.19`, `2026년 12월 19일` 형태도 파싱한다) |
| `title` | 에피소드 제목 |
| `summary` | 주요내용. `1부 심층`, `2부 추가 이슈`, `매크로`, `실적·기업`, `산업·테마` 같은 구성 라벨은 볼드로 분리해 보여준다. 줄바꿈은 문단으로 나눈다 |
| `link` | 스포티파이 에피소드 URL. `sandbox://` 링크거나 비어 있으면 듣기 버튼 대신 "기록만 있음"으로 표시한다 |
| `show` | 쇼 이름. 값에 "딥다이브"가 있으면 딥다이브, "미국"이 있으면 미국 시장, "한국경제"가 있으면 한국경제, 그 외는 "그 외"로 분류해 필터 칩에 묶는다 |

- 정렬은 페이지가 일자 내림차순으로 한다(같은 날이면 시트 아래쪽 행이 먼저).
- 0편인 쇼의 필터 칩은 숨기되, 딥다이브 칩은 항상 보여준다.

## DATA_URL 설정법

1. Google Sheets에 연결된 Apps Script를 웹앱으로 배포한다
   (읽기 전용 JSON만 내보내는 통로. `?sheet=episodes` 요청에 위 배열을 반환).
2. 배포 URL(`https://script.google.com/macros/s/.../exec`)을 `config.js`에 채운다.

```js
const DATA_URL = "https://script.google.com/macros/s/.../exec";
```

3. `DATA_URL`이 비어 있거나 fetch에 실패하면 페이지는 로딩/오류 안내를 보여준다.
   데이터 자체는 코드에 넣지 않는다.

## 로컬 확인

```bash
python3 -m http.server 8000
# http://localhost:8000 접속
```

`DATA_URL`을 채우기 전에는 "데이터 주소가 아직 설정되지 않았습니다" 안내가 뜨는 것이 정상이다.
