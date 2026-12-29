아쟁 합성음을 만들고 재는 도구입니다. 소리의 본체는 js/aj_voice_worklet.js(계산)와 js/voice.js(앱과 잇는 부분)이고, 이 폴더의 파일은 앱을 돌리는 데 필요하지 않습니다.

■ 소리를 만드는 방법
녹음한 소리를 쓰지 않고, 활로 켜는 줄을 그 자리에서 계산합니다.
1. 줄: 활이 닿는 점을 사이에 둔 지연선 두 개. 활에 붙었다 미끄러지는 마찰을 풀어, 한 주기에 한 번 미끄러지는 고른 떨림을 만듭니다.
2. 활: 화면이 보내는 활의 빠르기(세기)와 방향, 줄 번호를 받습니다. 줄이나 방향이 바뀌면 새로 활을 댑니다.
3. 거친 소리: 활털이 스치는 소리(hiss), 쉰 소리(rough), 마찰의 힘을 흔드는 잡음(noise)을 따로 둡니다.
4. 울림: 울림통 공명 20개, 켜지 않는 줄 8개의 따라 울림, 방의 울림을 더합니다.
AudioWorklet을 쓸 수 없는 브라우저에서는 예전의 간단한 소리가 납니다(voice.js의 simpleVoice).

■ 소리를 바꾸는 방법
기본값은 aj_voice_worklet.js의 AJ_DEF에 있습니다. 켜는 중에는 voice.configure({ hiss, rough, bright, wet, sym })로 바꿉니다.
  hiss    활의 거침            0~0.15   기본 0.05
  rough   쉰 소리              0~0.07   기본 0.02   (0.08부터 떨림이 흐트러지기 시작합니다)
  bright  밝기                 0~1      기본 0.5
  wet     방의 울림            0~0.6    기본 0.3
  sym     다른 줄의 따라 울림  0~0.06   기본 0.02
거친 활은 { hiss: 0.1, rough: 0.05 }, 맑은 활은 { hiss: 0.015, rough: 0.005 }입니다.
줄의 값(force, stick, fc, loss, beta…)을 바꾸면 음높이와 음량이 달라지므로, calib.py로 level, tilt, flat을 다시 구해 넣어야 합니다.

■ 다시 재는 방법
빈 폴더에 이 폴더의 파일을 .txt를 떼어 옮기고, js/aj_voice_worklet.js를 같은 자리에 두고, out 폴더를 만듭니다. Node와 Python(numpy, scipy, matplotlib)이 필요합니다.
  node f1.mjs '{}' 48000; python3 meas.py 48000      37음을 만들어 음높이, 음량, 배음을 잰다
  python3 calib.py '{"drift":0,"jitter":0}'          음높이와 음량의 보정값을 구한다
  python3 pg.py                                      활의 세기에 따라 음높이가 달라지는 정도(flatG)
  node rg4.mjs                                       37음 × 세기 5가지 × 난수 6가지에서 떨림이 한 주기에 한 번인지 센다
  node rg5.mjs                                       농현과 추성 동안에도 떨림이 고른지 센다
  node t3.mjs; python3 t3.py; python3 vib.py         활 바꾸기, 음계, 약한 활, 농현을 따라가는 정도
  python3 atk.py '{}' seed '[7]'                     활을 댄 뒤 떨림이 고르게 될 때까지의 시간
  node t5.mjs                                        계산 시간, 96kHz, 조용할 때 쉬는지
  python3 trace.py http://localhost:8000/index.html  앱이 실제로 보내는 값을 받아 적는다(playwright 필요). segs.py로 한 음에 활이 한 번인지 보고, t4.mjs로 그 값의 소리를 만든다
  python3 vt.py 주소 worklet|noworklet|nogl, python3 vt2.py 주소     앱에서 소리가 나는지, 소리 끄기와 화면 가리기가 되는지 본다
  body.py, bodyfit.py                                울림통 공명의 응답을 그리고, 자리와 부호를 고른다
  dec.py, cmp.py, gap.py, feat.py                    첼로, 비올라, 피들 녹음과 견준다(녹음은 따로 받아 sf 폴더에 둔다)

■ 잰 결과(2026-12-29)
  음높이         흔들림을 끄면 −0.9~+0.6센트(48kHz), −0.7~+0.6센트(44.1kHz). 흔들림을 켜면 약 ±2센트
  음량           37음의 차이 5.5dB 안(A가중)
  떨림의 고르기  고르지 않은 구간 0.0%, 0.2초 넘게 이어진 경우 1110번 가운데 0번(48kHz와 44.1kHz)
  농현           위아래 1.5반음, 1초에 4~6번을 약 20ms 늦게, 최대 18센트 차이로 따라간다
  배음 대 잡음   낮은 음 21.5dB, 가운데 21.8dB, 높은 음 24.4dB. 같은 방법으로 잰 첼로, 비올라, 피들 녹음은 22.6~30.6dB
  계산량         실시간의 약 56배 빠르기(시험한 서버의 Node에서)

■ 근거와 한계
  아쟁 울림통을 잰 자료와 아쟁 녹음은 구하지 못했습니다. 음색과 잡음은 gleitz/midi-js-soundfonts의 FluidR3_GM과 MusyngKite에 든 첼로, 비올라, 피들 소리를 재서 그 범위를 참고했습니다. 이 녹음은 재는 데만 썼고, 앱과 저장소에 넣지 않았습니다.
  아쟁의 소리가 마찰음이 섞여 거칠다는 국립국악원 국악사전의 설명에 따라, 그 녹음들보다 조금 더 거칠게 두었습니다(https://www.gugak.go.kr/ency/topic/view/1052).
  줄의 길이는 사진에서 되짚은 어림값입니다.
  사람이 귀로 듣고 맞춘 값이 아닙니다. 연주자와 교사의 확인, 실제 휴대폰과 Safari, Firefox에서의 확인이 남아 있습니다.
