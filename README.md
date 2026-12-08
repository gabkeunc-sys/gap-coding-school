# GAP CODING 파이썬 실습실
[개발용 실습실](https://gabkeunc-sys.github.io/gap-coding-school/) · [관리자](https://gabkeunc-sys.github.io/gap-coding-school/admin/)

실행 입력에 줄 단위 값을 넣고 코드를 실행합니다. 제출 시 문제별 입력 사례로 코드를 실행해 형성평가 점수를 기록합니다. Google 로그인 후 다른 기기에서도 작성 중인 코드와 개인별 성취를 이어갈 수 있습니다.

데스크톱의 로컬 Qwen은 첫 질문에서 모델을 준비합니다. 스마트폰은 외부 API로 질문합니다. 사용자가 전송하는 코드와 출력의 범위는 도움 패널에 표시됩니다.

## 배포
개발 환경은 GitHub Pages의 main 브랜치를 사용합니다. 운영 환경은 별도 Supabase 프로젝트에 migrations를 순서대로 적용하고 school-admin 및 tutor 함수를 배포합니다. 두 함수는 요청별로 사용자 액세스 토큰을 검증합니다. tutor는 OPENAI_API_KEY를 함수 시크릿으로 읽습니다.

Google OAuth 웹 클라이언트의 승인된 리디렉션 URI는 해당 프로젝트의 /auth/v1/callback이며 Supabase Auth의 허용 주소에는 앱 루트와 admin/ 주소를 등록합니다. 운영 배포는 production 환경에 SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, NETLIFY_SITE_ID 변수와 NETLIFY_AUTH_TOKEN 시크릿을 설정하고 검수한 커밋에 v로 시작하는 태그를 붙여 실행합니다.

