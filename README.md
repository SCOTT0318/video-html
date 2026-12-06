# 영상.오디오 회의

Vite로 실행하는 회의안입니다. 회의 일시를 조정하고 달력을 PNG로 내려받거나, 회의록을 작성하고 자료실에서 음원과 영상을 재생할 수 있습니다.

## 로컬 실행

Node.js 22.12 이상과 npm이 필요합니다. `package.json`이 있는 저장소 최상위에서 실행합니다.

```sh
npm install
npm run dev
```

터미널에 표시되는 로컬 주소를 엽니다. 자료실에서 파일 여러 개를 선택해 업로드하면 `.local-materials/`에 저장됩니다. 서버를 다시 시작해도 목록과 파일을 열 수 있습니다. 이 폴더는 Git과 Vercel 배포에서 제외됩니다. 배포용 정적 빌드는 `npm run build`입니다.

## Vercel 연결

1. Vercel에서 이 GitHub 저장소를 가져옵니다. Root Directory는 저장소 최상위이고 Framework Preset은 Vite입니다.
2. 프로젝트에 **Private** [Vercel Blob 저장소][blob]를 연결합니다. 연결 옵션에서 읽기·쓰기 토큰을 환경 변수로 추가해 `BLOB_READ_WRITE_TOKEN`이 설정되게 합니다.
3. 프로젝트의 환경 변수에 `MEETING_ACCESS_CODE`를 추가합니다. 이 값은 자료실을 함께 사용할 사람에게 공유하는 접속 코드입니다. 추측하기 어려운 임의의 영문·숫자로 정하세요.
4. 환경 변수를 추가한 환경으로 다시 배포한 뒤 페이지의 자료실에 접속 코드를 입력합니다.

파일은 브라우저에서 Blob으로 직접 전송됩니다. 음향·영상 미리보기와 다운로드에는 해당 파일에만 유효한 임시 링크를 사용합니다. 파일 자체는 자료실에 저장되며, 회의 일정과 작성 중인 회의록은 접속한 브라우저에 저장됩니다.

[blob]: https://vercel.com/docs/vercel-blob/private-storage
