# 5e-figure — 5E AI 그림 엔진 (시험지용 과학 그림)

## 설치: Claude에게 이 링크만 주세요
Claude 앱 → **Code** 탭 → 아무 폴더나 열고:
```
https://github.com/seungyeon980808-pixel/5e-figure 설치해 줘
```

> **Claude에게 (이 저장소 설치를 부탁받았을 때)**
> 1. **윈도우**면 PowerShell에서 아래 한 줄을 실행한다(사용자에게 「설치 스크립트를 실행한다」고 한 줄 알리고 승인받는다):
>    ```powershell
>    powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/seungyeon980808-pixel/5e-figure/main/install.ps1 | iex"
>    ```
>    Node.js·Git(없을 때만) → Codex·Claude 명령줄 → 이 플러그인 → `codex login`(브라우저에서 ChatGPT 로그인) → `figure.mjs doctor`까지 한다.
> 2. **맥**이면: `brew install node` → `npm i -g @openai/codex @anthropic-ai/claude-code` → `claude plugin marketplace add seungyeon980808-pixel/5e-figure` → `claude plugin install 5e-figure@5e-figure` → `codex login` → `node ~/.claude/plugins/marketplaces/5e-figure/figure.mjs doctor`.
> 3. 끝나면 Claude 앱을 껐다 켜라고 안내한다. 다시 켜면 `5e-figure` 스킬이 보인다.

필요한 것: ChatGPT 구독(Codex 로그인), Node.js 20+. 다른 패키지는 설치하지 않는다(pngjs는 저장소 안에 들어 있음).

## 무엇을 하나
5E 앱의 AI 그림 엔진을 앱 밖에서 그대로 쓴다.

| 명령 | 하는 일 |
|---|---|
| `node figure.mjs make "요청" --subject 생명과학` | 새 그림: 요청 정리 → **평가원·학평 기출 그림 20,803장 색인**에서 참고 그림 3장 → GPT로 그리기 → 설명 문장 지우기 → 흑백 |
| `node figure.mjs edit 그림.png "고칠 것"` | 고치기: 고칠 곳 찾기 → 그 부분 고치기 → 나머지 그대로인지 확인(끝내 안 되면 앞 그림 유지) |
| `node figure.mjs convert 원본.png --kind textbook\|exam` | 바꾸기: 교과서·기출 그림 → 글자 없는 시험지용 흑백 그림(교과서는 원본 목록과 대조해 빠진 것만 다시 그리기) |
| `node figure.mjs doctor` | 설치·로그인·색인·참고 그림 서버 확인 |

결과는 `<out>/fig-1.png` + `result.json`(고른 참고 기출, 지운 설명 문장, 대조 결과, 걸린 시간). 한 장에 보통 1분 안팎.

## 구성
- `engine/` — 5E 저장소의 그림 엔진 **사본**(손으로 고치지 않음). 어느 갈래·어느 시각에서 복사했는지는 `engine/SOURCE.json`.
  - 지금 사본: 5E `release/1.7.2` 작업 사본(커밋 안 된 최신 상태) — 1.7.2 출시 전 엔진.
- `tools/sync-from-5e.mjs <5E 작업 사본>` — 5E가 바뀌면 다시 복사한다.
- `lib/node-adapter.mjs` — 앱 밖 연결부: ChatGPT 직접 호출(5E와 같은 방식, Codex 로그인 파일을 읽기만 함, 막히면 공식 `codex exec`로 한 번 더), Node 흑백 처리, 색인 읽기.
- `skills/5e-figure/SKILL.md` — Claude가 쓰는 법.
- 참고 그림은 5E 기출 서버(Cloudflare Worker)에서 로그인 없이 받는다.

## 앱과 다른 점
- 5E 앱의 라벨 객체(켬·끔 되는 글자·지시선 라벨)는 없다 — 글자는 그림에 그려진 채로 나온다.
- 앱의 로컬 글자 지우기·바꾸기(브라우저 캔버스)는 쓰지 않고 AI로 고친다.

## 알아 둘 것
- ChatGPT 직접 호출은 Codex 로그인으로 ChatGPT 서버를 부르는 방식이라 공식 공개 API가 아니다. 막히면 `codex exec`(공식 CLI)로 넘어간다.
- 라이선스: AGPL-3.0 (5E와 같음). pngjs(MIT)는 `lib/vendor/pngjs`.
