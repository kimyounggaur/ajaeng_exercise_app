「아쟁 계이름 앱 구상」의 2단계 화면을 만드는 스크립트입니다. 확장자 .txt를 떼고 씁니다. 모델(data/player.txt)과 모듈(js/aj_player.js)은 앱용 묶음(아쟁 앱용 묶음.zip)의 것과 같습니다.

notes2.py   요청하신 24음과 아쟁의 37음을 줄과 깊이에 맞춘다(notes.json). measure를 붙이면 반음 15개의 자세를 앱용 GLB에서 잰다(semis.json)
gen2.py     notes.json, semis.json, style2.css로 index.html을 만들고, 앱용 묶음의 GLB와 모듈을 싸 넣는다. 음계 표가 js/follow.js의 음계와 같은지도 확인한다
shots2.py   3D를 열 수 없는 기기에 보여 줄 음별 그림 37장(img/n)을 앱 화면에서 찍는다
t2.py       음 고르기의 단추 56가지와 단축키 21가지, 여섯 음계의 오르내리기 86음, 틀렸을 때의 안내, 먼저 누르기, 틀린 음만, 악기로 켜기를 눌러 본다
nogl2.py    3D가 없는 브라우저, 움직임을 줄인 기기, 모델을 받는 동안에 음계 따라 하기가 되는지 본다

js/app.js      화면: 단추와 단축키, 3D, 줄 지도와 깊이 자, 따라 하기의 판, 소리, 그림 화면
js/follow.js   음계 따라 하기: 음계 여섯 가지(SCALES), 차례, 안내 글. 화면이나 3D 코드에 기대지 않아 다른 앱에도 쓸 수 있다
음계를 더하려면 SCALES에 음의 id와 판에 그릴 줄 번호를 적는다. 판은 올린 반음 수 4까지를 그린다(한 줄짜리 음계는 7까지)
한 음의 길이와 알려 주기까지의 시간은 follow.js의 SEC와 WAIT에 있다

1단계(2026-12-27): gen2.py로 index.html을 만든 뒤 python3 src/stage1.py.txt를 실행하면 구상 메모를 빼고 밝은 화면(style3.css)을 씌운다(이미 적용했으면 건너뛴다). 깊이 글은 0.5cm 단위로 적는다(app.js의 cmDepth, follow.js의 dep). 1단계에서 넣지 않은 것: 줄별 건반 묶음, 그림 위 깊이 화살표, 합친 줄 지도, 오선, 수업 모드.

합성음(2026-12-29): js/voice.js가 js/aj_voice_worklet.js의 활로 켜는 줄 모델을 돌린다. 만들고 재는 도구와 잰 결과는 src/voice/README.txt에 있다.
