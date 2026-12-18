"""Label-agnostic counts of UI and content signals shared across languages and sites."""

import math
import re

import numpy as np

CUES = [
    r"장바구니|add to (cart|bag)|buy now|바로 구매|구매하기|배송비|무료배송|결제하기|checkout",
    r"(?:₩|\$|€)\s*\d|\d[\d,]*\s*원\b|\b(?:KRW|USD|EUR)\b",
    r"옵션 선택|상품 목록|판매가|최저가|상품평|혜택가|재고|할인|세일|사이즈|품절|free shipping|in stock|out of stock|select size|shop (men|women)|sale price",
    r"득점|실점|승점|승률|홈런|타율|타점|방어율|세트 득실|정규리그|경기 결과|경기 일정|플레이오프|오프사이드|rebounds|home runs?|touchdown|pitcher|goals? scored|innings?|assists",
    r"팀 순위|선수 기록|선수 순위|리그 순위|중계|스코어|경기 기록|선발|경기장|선수단|scoreboard|box score|standings|fixtures|play.by.play|matchday|match results|playoffs",
    r"\b\d{1,3}\s*[-:]\s*\d{1,3}\b|\d+승\s*\d+패|승\s*무\s*패|순위\s*팀|\b(?:W\s+L|PTS\s+REB|GF\s+GA)\b",
    r"공식 뮤직비디오|뮤직비디오|직캠|댄스 커버|경기 하이라이트|역전골|게임 플레이|플레이 영상|스피드런|official (music video|trailer)|fancam|dance practice|gameplay|speedrun|walkthrough gameplay|match highlights",
    r"재생 대기|선곡표|청취|주파수|곡 목록|노래 모음|재생목록|음원|전곡|연속 듣기|now playing|tune in|station directory|radio station|track list|tracklist|playlist|listen live",
    r"타이머|뽀모도로|집중 시간|휴식 시간|배경음|백색 소음|pomodoro|countdown|focus timer|study with me|break timer|white noise",
    r"업로드.{0,8}(테스트|확인)|녹화.{0,8}(시험|점검|테스트)|송출.{0,8}(시험|점검|테스트)|연결 점검|화질 확인|test (recording|upload|footage|stream)|stream (check|test)|mic check",
    r"파일 선택|파일을 선택|붙여넣|템플릿 선택|업로드하세요|불러오기|파일을 끌어|choose file|paste your|upload (a|your)|drop (a|your|files)|select template|load example|new project",
    r"공식 문서|튜토리얼|강좌|강의|실습|예제|해설|수업|학습 목표|tutorial|documentation|worked example|lesson|workshop|reference guide|getting started|learn how|code sample",
    r"구현|디버깅|행렬|역전파|최적화|복잡도|매개변수|자료 구조|테스트 코드|오류 해결|함수|implementation|dependency|constructor|gradient|unit test|debugging|regression analysis|tensor|compile",
    r"\b(def|assert|import|class|select|from|join|async|await)\s+[a-z_]|\b(const|let|var|func|return)\s+[a-z_]|=>|torch\.|np\.|pd\.|\.fit\(|\.predict\(",
]
PATTERNS = [re.compile(x, re.IGNORECASE) for x in CUES]
STUDY_PATTERNS = (PATTERNS[11], PATTERNS[12], PATTERNS[13])

# Multi-referent disambiguation / index pages (language- and site-agnostic structural cues).
DISAMBIGUATION_PATTERN = re.compile(
    r"\((?:disambiguation|동음이의(?:어)?)\)|"
    r"\b(?:may|can|might|also)\s+refer\s+to\b|"
    r"\brefer(?:s)?\s+to\s+one\s+of\b|"
    r"\bmay\s+represent\s*:|"
    r"\btopics\s+referred\s+to\s+by\s+the\s+same\s+term\b|"
    r"\bThere\s+are\s+many\s+[^.\n]{1,60},\s+including\s*:|"
    r"동음이의어\s*문서|모든\s*동음이의어|"
    r"다음(?:과\s*같은|\s*여러|\s*의)?\s*(?:뜻|의미)(?:이|가|로|을|를)?\s*(?:있다|있으며|쓰인다)|"
    r"에는\s*다음\s*뜻이\s*있다|"
    r"다음을\s*(?:가리킨다|의미한다|일컫는다|뜻한다)|"
    r"다른\s*뜻은\s*다음과\s*같다|"
    r"(?:은|는)\s*다음과\s*같다\s*[:.]",
    re.IGNORECASE,
)

# Interior leisure/commerce cues checked inside the middle half of long bodies (>=750 chars).
INTERIOR_LEISURE_PATTERN = re.compile(
    r"장바구니\s*(?:담기|추가|결제|이동)|바로\s*구매|구매하기|무료배송|결제하기|add to (?:cart|bag)|buy now|"
    r"득점|실점|승점|홈런|타율|방어율|경기\s*결과|플레이오프|경기\s*하이라이트|역전골|scoreboard|box score|touchdown|match highlights|"
    r"공식\s*뮤직비디오|뮤직비디오|직캠|댄스\s*커버|게임\s*플레이|스피드런|패치\s*노트|스팀\s*할인|official (?:music video|trailer)|fancam|gameplay|speedrun|"
    r"웹툰\s*\d+\s*화|웹소설|먹방|아이돌\s*컴백|연예\s*가십|예능\s*레전드|배당률|승부\s*예측|celebrity gossip|loot box|gacha",
    re.IGNORECASE,
)


def features(titles_and_full, *, include_extended=True):
    rows = []
    for title, full in titles_and_full:
        body = full[len(title) :] if title and full.startswith(title) else full
        base = [math.log1p(min(8, len(rx.findall(text)))) for text in (title, body) for rx in PATTERNS]
        if include_extended:
            t_dis = math.log1p(min(8, len(DISAMBIGUATION_PATTERN.findall(title))))
            b_dis = math.log1p(min(8, len(DISAMBIGUATION_PATTERN.findall(body))))
            if len(body) >= 750:
                q1, q3 = len(body) // 4, (3 * len(body)) // 4
                mid_body = body[q1:q3]
                outer_body = body[:q1] + " " + body[q3:]
                mid_hits = len(INTERIOR_LEISURE_PATTERN.findall(mid_body))
                mid_off = math.log1p(min(8, mid_hits))
                outer_study = sum(len(rx.findall(outer_body)) for rx in STUDY_PATTERNS)
                conflict = math.log1p(min(8, mid_hits)) if (mid_hits > 0 and outer_study > 0) else 0.0
            else:
                mid_off = 0.0
                conflict = 0.0
            base.extend((t_dis, b_dis, mid_off, conflict))
        rows.append(base)
    return np.array(rows, dtype=np.float32)
