# Colorwork Studio 모티프 JSON

ChatGPT로 새 도안을 만들 때는 아래 예시처럼 `colorwork-motif-test` 버전 1로 요청한다. 앱의 **Motif editor → Import JSON / PNG**에서 파일을 선택하고 크기와 색상 수, 제작 게이지를 확인한다.

## 5코 × 5단 예시

```json
{
  "format": "colorwork-motif-test",
  "version": 1,
  "name": "Diamond",
  "width": 5,
  "height": 5,
  "origin": "top-left",
  "rowOrder": "top-to-bottom",
  "columnOrder": "left-to-right",
  "palette": ["#000000", "#FFFFFF"],
  "rows": ["..0..", ".010.", "01110", ".010.", "..0.."]
}
```

- `width`는 가로 칸 수, `height`는 단 수다. 각각 1~512 사이 정수를 쓴다.
- `rows`에 맨 위부터 한 줄씩 문자열로 넣는다. 한 줄은 왼쪽부터 오른쪽으로 기록한다. 차트에서 1코·1단은 마지막 줄의 마지막 문자다.
- 모든 줄의 문자 수는 `width`와 같고 줄 수는 `height`와 같아야 한다. 공백이나 구분자를 넣지 않는다.
- `palette`에는 `#RRGGBB` 색상을 순서대로 최대 64개까지 넣는다. `0`은 첫 번째 색, `1`은 두 번째 색이다. 색상 번호는 `0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_` 순서로 한 글자씩 쓴다.
- `.`은 아래쪽 그림이 비치는 투명한 칸이다. 검정 배경을 유지하려면 위 예시의 `.` 자리에 `0`을 쓴다.

## 편집 후 저장

**Saved motifs**는 현재 브라우저에 자동 저장한 도안을 연다. **Save a copy**는 현재 상태의 독립 사본을 만든다. 원본을 그대로 두려면 수정하기 전에 사본부터 만든다.

**Download JSON**은 `colorwork-motif` 버전 1 파일을 내려받는다. 원본 격자 정보에 ID, 저장 시각, 제작 게이지와 현재 게이지가 포함된다. 이미 같은 ID가 있는 파일을 가져오면 별도 사본으로 연다.

## 스카프 작업대에서 사용하기

**Composer → Import**에서 모티프 JSON 또는 PNG를 열면 라이브러리에 저장되고 현재 스카프에 한 번 배치된다. 이미 저장한 모티프는 왼쪽 목록에서 클릭하거나 차트로 끌어온다.

- 모티프를 겹치면 오른쪽 **Layers** 목록에서 위쪽에 있는 그림이 앞에 보인다. 선택한 그림은 방향키로 한 칸씩 옮긴다. **Start row**는 맨 아래 단을 1로 센다.
- 검정 배경을 유지하려면 그대로 둔다. 선택한 그림의 **Edit pixels → Clear connected**로 바깥 검정을 클릭하면 연결된 부분만 투명해진다. 검정을 전부 지우려면 **Clear color**를 선택해 검정 칸을 클릭한다. **Apply edits**는 이 배치에만 적용된다.
- **Duplicate design**으로 다른 시안을 만들 수 있다. 라이브러리 원본을 고쳐도 기존 배치는 유지된다. 선택한 배치를 최신 원본으로 교체할 때만 **Use library version…**을 누른다.
- **Download JSON**으로 모든 시안과 배치별 픽셀을 함께 저장한다. 복구할 때는 **Scarves → Open scarf JSON**을 사용한다. 라이브러리 원본이 없어도 배치 사본을 편집할 수 있다.
- **Save as PDF**는 현재 시안에서 보이는 레이어를 합쳐 1단부터 96단씩 출력한다. 차트 밖으로 나간 그림은 **Find layer**로 찾아 옮기거나 크기를 줄이거나 숨긴 뒤 출력한다.
