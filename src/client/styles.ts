/** 桌宠自己的样式。全部使用独有的 dshc- 前缀，避免和宿主/其它插件互相污染。 */

export const STYLE_ID = 'dsh-corgi-pet-style'

export const CSS = `
.dshc-root{
  --dshc-tan:#E3A155; --dshc-tan-d:#C9823A; --dshc-ink:#3B3230; --dshc-muted:#8C8073;
  --dshc-line:#E8E0D5; --dshc-cream:#FFF6E9;
  --look-x:0px; --look-y:0px;
  position:fixed; z-index:2147483000; width:240px; height:220px;
  pointer-events:none; font-family:system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;
  color:var(--dshc-ink); line-height:1.6; user-select:none;
}
.dshc-root *{box-sizing:border-box}
.dshc-stage{position:absolute; inset:0; pointer-events:none}
.dshc-ground{
  position:absolute; left:50%; bottom:11px; transform:translateX(-50%);
  width:80px; height:12px; border-radius:50%;
  background:radial-gradient(ellipse at 50% 45%, rgba(104,74,44,.32), rgba(104,74,44,.11) 52%, rgba(104,74,44,0) 72%);
  filter:blur(2px); opacity:0; transition:opacity .25s;
}
.dshc-root[data-connected="1"] .dshc-ground{opacity:1}

/* ---------- 立绘与姿势 ---------- */
.dshc-pet{
  position:absolute; left:50%; bottom:6px; transform:translateX(-50%);
  transform-origin:bottom center; cursor:grab; pointer-events:auto;
  transition:opacity .25s, filter .25s, bottom .3s;
}
.dshc-pet:active{cursor:grabbing}
.dshc-idle{transform-origin:bottom center}
.dshc-turn{transform-origin:bottom center; transition:transform .26s cubic-bezier(.22,.9,.3,1)}
.dshc-tilt{transform-origin:bottom center; transition:transform .7s cubic-bezier(.22,.9,.3,1)}
.dshc-look{transform:translate3d(var(--look-x),var(--look-y),0); transition:transform .28s ease-out}
.dshc-root[data-near="1"] .dshc-look{transform:translate3d(var(--look-x),calc(var(--look-y) - 4px),0)}
.dshc-imgwrap{position:relative; display:block; transform-origin:bottom center}
.dshc-imgwrap img{
  display:block; height:88px; width:auto;
  filter:drop-shadow(0 5px 8px rgba(90,65,40,.18));
  -webkit-user-drag:none;
  animation:dshc-swap .22s ease both;
}
.dshc-puppet{position:relative; width:60.6px; height:88px}
.dshc-puppet img{
  position:absolute; left:0; top:0; height:88px; width:auto;
  filter:drop-shadow(0 5px 8px rgba(90,65,40,.18));
  animation:none;
}
.dshc-puppet .dshc-body{
  z-index:0;
  transform-origin:50% 97%;
  animation:dshc-body-breath 4.6s ease-in-out infinite;
}
.dshc-puppet .dshc-head{
  position:absolute; inset:0; z-index:1;
  transform-origin:50% 63%;
  animation:dshc-head-idle 7.6s ease-in-out infinite;
}
/* 耳朵单独一层：绝大部分时间与底图完全重合，只在固定节拍抖一下 */
.dshc-puppet .dshc-ear{
  position:absolute; inset:0; z-index:2;
  transform-origin:50% 27.6%;
  will-change:transform;
}
.dshc-puppet .dshc-ear-l{transform-origin:30.6% 27.6%; animation:dshc-ear-l 7.2s ease-in-out infinite}
.dshc-puppet .dshc-ear-r{transform-origin:69.4% 27.6%; animation:dshc-ear-r 8.6s ease-in-out infinite; animation-delay:-3.3s}
@keyframes dshc-body-breath{
  0%,100%{transform:scale(1,1) translateY(0)}
  50%{transform:scale(1.008,1.02) translateY(-.35px)}
}
@keyframes dshc-head-idle{
  0%,100%{transform:rotate(-2.6deg) translate(-.7px,.4px)}
  14%{transform:rotate(-.4deg) translate(.4px,-1.1px)}
  30%{transform:rotate(2.4deg) translate(.7px,-.7px)}
  40%{transform:rotate(3.2deg) translate(.8px,-.5px)}
  52%{transform:rotate(1.1deg) translate(.3px,-1px)}
  70%{transform:rotate(-1.9deg) translate(-.5px,-.8px)}
  86%{transform:rotate(-3.1deg) translate(-.8px,-.2px)}
}
@keyframes dshc-ear-l{
  0%,56%,64%,100%{transform:rotate(0deg)}
  58%{transform:rotate(-8deg)}
  60%{transform:rotate(3.5deg)}
  62%{transform:rotate(-2deg)}
}
@keyframes dshc-ear-r{
  0%,50%,58%,100%{transform:rotate(0deg)}
  52%{transform:rotate(8deg)}
  54%{transform:rotate(-3.5deg)}
  56%{transform:rotate(2deg)}
}
.dshc-video{
  display:block; height:88px; width:auto;
  filter:drop-shadow(0 5px 8px rgba(90,65,40,.18));
  pointer-events:none;
  animation:dshc-swap .22s ease both;
}
@keyframes dshc-swap{from{opacity:.55;transform:scale(.985)}to{opacity:1;transform:scale(1)}}
.dshc-root[data-view="side"] .dshc-imgwrap img,
.dshc-root[data-view="stand"] .dshc-imgwrap img{height:92px}
.dshc-root[data-view="belly"] .dshc-imgwrap img{height:84px}

/* 眨眼：正视时在眼睛位置盖一条毛色眼睑 */
.dshc-lids{position:absolute; inset:0; pointer-events:none}
.dshc-lids i{
  position:absolute; top:37.2%; left:34.5%; width:10.5%; height:3.4%;
  background:#4B352C; border-radius:50%; opacity:0; transform:scaleY(.1);
  transition:opacity .05s linear, transform .05s linear;
}
.dshc-lids i + i{left:59%}
.dshc-lids.on i{opacity:.92; transform:scaleY(1)}

.dshc-root[data-tilt="l"] .dshc-tilt{transform:rotate(-2deg) translateY(-2px)}
.dshc-root[data-tilt="r"] .dshc-tilt{transform:rotate(2deg) translateY(-2px)}
.dshc-root[data-alert="1"] .dshc-pet{bottom:15px}
.dshc-root[data-sad="1"] .dshc-pet{filter:grayscale(.3) brightness(.94)}
.dshc-root[data-breathe="1"] .dshc-imgwrap{animation:dshc-breathe 5.2s ease-in-out infinite}
/* 分层 puppet 自己呼吸，外层不再整体缩放，避免头跟着身体一起变形 */
.dshc-root[data-breathe="1"] .dshc-imgwrap[data-puppet="1"]{animation:none}
.dshc-root[data-breathe="1"] .dshc-idle{animation:dshc-sway 8s ease-in-out infinite}
@keyframes dshc-breathe{
  0%,100%{transform:scaleY(1) scaleX(1)}
  50%{transform:scaleY(1.012) scaleX(.996)}
}
@keyframes dshc-sway{
  0%,100%{transform:rotate(-.5deg) translateY(0)}
  50%{transform:rotate(.5deg) translateY(-1px)}
}

/* ---------- 状态与动作 ---------- */
.dshc-root[data-walk="1"] .dshc-pet{animation:dshc-walk 1.5s ease-in-out infinite}
@keyframes dshc-walk{
  0%,100%{transform:translateX(-50%) translateY(0) rotate(0)}
  25%{transform:translateX(-50%) translateY(-2px) rotate(-.7deg)}
  50%{transform:translateX(-50%) translateY(0) rotate(0)}
  75%{transform:translateX(-50%) translateY(-2px) rotate(.7deg)}
}
.dshc-root[data-fx="hop"] .dshc-pet{animation:dshc-hop .9s cubic-bezier(.22,.9,.3,1)}
@keyframes dshc-hop{
  0%{transform:translateX(-50%) translateY(0) scale(1)}
  18%{transform:translateX(-50%) translateY(2px) scale(1.03,.94)}
  45%{transform:translateX(-50%) translateY(-17px) scale(.985,1.02)}
  66%{transform:translateX(-50%) translateY(0) scale(1.045,.955)}
  80%{transform:translateX(-50%) translateY(-4px) scale(.995,1.005)}
  100%{transform:translateX(-50%) translateY(0) scale(1)}
}
.dshc-root[data-fx="wag"] .dshc-pet{animation:dshc-wag 1.2s ease-in-out}
@keyframes dshc-wag{
  0%,100%{transform:translateX(-50%) rotate(0)}
  12%{transform:translateX(-50%) rotate(-3deg)}
  24%{transform:translateX(-50%) rotate(3deg)}
  36%{transform:translateX(-50%) rotate(-3deg)}
  48%{transform:translateX(-50%) rotate(3deg)}
  62%{transform:translateX(-50%) rotate(-2deg)}
  76%{transform:translateX(-50%) rotate(1.5deg)}
  90%{transform:translateX(-50%) rotate(-.5deg)}
}
.dshc-root[data-fx="shake"] .dshc-pet{animation:dshc-shake .8s ease-in-out}
@keyframes dshc-shake{
  0%,100%{transform:translateX(-50%) rotate(0)}
  12%{transform:translateX(calc(-50% - 3px)) rotate(-1.5deg)}
  24%{transform:translateX(calc(-50% + 3px)) rotate(1.5deg)}
  36%{transform:translateX(calc(-50% - 3px)) rotate(-1.5deg)}
  48%{transform:translateX(calc(-50% + 3px)) rotate(1.5deg)}
  64%{transform:translateX(calc(-50% - 1.5px)) rotate(-.8deg)}
  80%{transform:translateX(calc(-50% + 1.5px)) rotate(.8deg)}
}
.dshc-root[data-fx="nod"] .dshc-pet{animation:dshc-nod 1.1s ease-in-out}
@keyframes dshc-nod{
  0%,100%{transform:translateX(-50%) translateY(0) rotate(0) scale(1)}
  20%{transform:translateX(-50%) translateY(2.5px) rotate(1.2deg) scale(1.005,.995)}
  40%{transform:translateX(-50%) translateY(-1px) rotate(-.5deg)}
  58%{transform:translateX(-50%) translateY(2px) rotate(.8deg)}
  74%{transform:translateX(-50%) translateY(0) rotate(-.3deg)}
  88%{transform:translateX(-50%) translateY(.8px) rotate(0)}
}
.dshc-root[data-fx="paw"] .dshc-pet{animation:dshc-paw 1.4s ease-in-out}
@keyframes dshc-paw{
  0%,100%{transform:translateX(-50%) translate(0,0) rotate(0) scale(1)}
  22%{transform:translateX(-50%) translate(4px,-4px) rotate(1.5deg) scale(1.01)}
  40%{transform:translateX(-50%) translate(0,0) rotate(-.6deg)}
  58%{transform:translateX(-50%) translate(3px,-3px) rotate(1deg)}
  74%{transform:translateX(-50%) translate(0,0) rotate(0)}
  86%{transform:translateX(-50%) translate(1px,-1px) rotate(.4deg)}
}
.dshc-root[data-fx="call"] .dshc-pet{animation:dshc-call 2s cubic-bezier(.22,.9,.3,1)}
@keyframes dshc-call{
  0%{transform:translateX(-50%) translateY(0) rotate(0) scale(1)}
  12%{transform:translateX(-50%) translateY(-7px) rotate(-2deg) scale(1.02,.985)}
  26%{transform:translateX(-50%) translateY(0) rotate(1.5deg)}
  40%{transform:translateX(-50%) translateY(-5px) rotate(-1deg)}
  54%{transform:translateX(-50%) translateY(0) rotate(1deg)}
  66%{transform:translateX(-50%) translateY(-3px) rotate(0)}
  78%{transform:translateX(-50%) translateY(0) scale(1.015,.99)}
  90%{transform:translateX(-50%) translateY(-1px)}
  100%{transform:translateX(-50%) translateY(0) scale(1)}
}
.dshc-root[data-fx="stretch"] .dshc-pet{animation:dshc-stretch 1.6s ease-in-out}
@keyframes dshc-stretch{
  0%,100%{transform:translateX(-50%) translateY(0) scale(1) rotate(0)}
  30%{transform:translateX(-50%) translateY(-3px) scale(.98,1.04) rotate(1deg)}
  55%{transform:translateX(-50%) translateY(0) scale(1.015,.985) rotate(-.7deg)}
  75%{transform:translateX(-50%) translateY(-1px) scale(.995,1.005) rotate(.3deg)}
}
.dshc-root[data-fx="yawn"] .dshc-pet{animation:dshc-yawn 1.9s ease-in-out}
@keyframes dshc-yawn{
  0%,100%{transform:translateX(-50%) rotate(0) scale(1)}
  25%{transform:translateX(-50%) rotate(-2deg) scale(.99,1.02)}
  55%{transform:translateX(-50%) rotate(-3deg) scale(1.02,.985)}
  78%{transform:translateX(-50%) rotate(-1deg) scale(1.005,.997)}
}
.dshc-root[data-fx="sad"] .dshc-pet{animation:dshc-sad 2.1s ease-in-out}
@keyframes dshc-sad{
  0%,100%{transform:translateX(-50%) translateY(0) scale(1)}
  18%{transform:translateX(-50%) translateY(5px) scale(1.005,.965)}
  55%{transform:translateX(-50%) translateY(5px) scale(1.005,.965)}
  72%{transform:translateX(-50%) translateY(4px) scale(1,.975)}
  88%{transform:translateX(-50%) translateY(2px) scale(1,.99)}
}
.dshc-root[data-fx="angry"] .dshc-pet{animation:dshc-angry 1.1s ease-in-out}
@keyframes dshc-angry{
  0%,100%{transform:translateX(-50%) rotate(0)}
  12%{transform:translateX(calc(-50% - 3px)) rotate(-1.8deg)}
  26%{transform:translateX(calc(-50% + 3px)) rotate(1.8deg)}
  40%{transform:translateX(calc(-50% - 2.5px)) rotate(-1.3deg)}
  54%{transform:translateX(calc(-50% + 2.5px)) rotate(1.3deg)}
  70%{transform:translateX(calc(-50% - 1px)) rotate(-.5deg)}
  84%{transform:translateX(-50%) rotate(0) scale(.99)}
}
.dshc-root[data-fx="pat"] .dshc-pet{animation:dshc-pat .9s ease-in-out}
@keyframes dshc-pat{
  0%,100%{transform:translateX(-50%) translateY(0) scale(1) rotate(0)}
  22%{transform:translateX(-50%) translateY(2px) scale(1.015,.965) rotate(-.6deg)}
  50%{transform:translateX(-50%) translateY(-1px) scale(.995,1.01) rotate(.6deg)}
  72%{transform:translateX(-50%) translateY(1px) scale(1.005,.997) rotate(-.2deg)}
}
.dshc-root[data-fx="nuzzle"] .dshc-pet{animation:dshc-nuzzle 1.1s ease-in-out}
@keyframes dshc-nuzzle{
  0%,100%{transform:translateX(-50%) translateX(0) rotate(0)}
  28%{transform:translateX(calc(-50% + 5px)) rotate(1.5deg)}
  55%{transform:translateX(calc(-50% - 3px)) rotate(-1deg)}
  78%{transform:translateX(calc(-50% + 1.5px)) rotate(.5deg)}
}
.dshc-root[data-dragging="1"] .dshc-pet{
  transform-origin:top center; animation:dshc-dangle 1.2s ease-in-out infinite;
}
@keyframes dshc-dangle{
  0%,100%{transform:translateX(-50%) rotate(-4deg) translateY(2px)}
  50%{transform:translateX(-50%) rotate(4deg) translateY(2px)}
}
.dshc-root[data-fx="land"] .dshc-pet{animation:dshc-land .65s cubic-bezier(.22,1.1,.36,1)}
@keyframes dshc-land{
  0%{transform:translateX(-50%) scale(1.03,.92)}
  45%{transform:translateX(-50%) scale(.99,1.02)}
  70%{transform:translateX(-50%) scale(1.005,.998)}
  100%{transform:translateX(-50%) scale(1)}
}
.dshc-root[data-connected="0"] .dshc-pet{filter:grayscale(.55) opacity(.65)}
.dshc-fade{animation:dshc-fadein .26s ease both}
@keyframes dshc-fadein{from{opacity:.25;transform:translateY(3px)}to{opacity:1;transform:translateY(0)}}

/* ---------- 气泡 ---------- */
.dshc-bubble{
  position:absolute; left:50%; top:2px; width:250px; transform:translateX(-50%);
  background:#fff; border-radius:13px; padding:10px 12px;
  box-shadow:0 6px 20px rgba(80,60,40,.16); pointer-events:auto;
  animation:dshc-bubblein .26s cubic-bezier(.22,.9,.3,1) both;
}
@keyframes dshc-bubblein{from{opacity:0;transform:translateX(-50%) translateY(8px) scale(.97)}to{opacity:1;transform:translateX(-50%) translateY(0) scale(1)}}
.dshc-bubble:after{
  content:""; position:absolute; bottom:-6px; left:50%; margin-left:-7px;
  width:14px; height:14px; background:#fff; transform:rotate(45deg); border-radius:2px;
}
.dshc-who{font-size:10.5px; color:var(--dshc-tan-d); font-weight:600; letter-spacing:.3px; margin-bottom:3px; display:flex; align-items:center; gap:6px}
.dshc-who span{font-weight:400; color:var(--dshc-muted); font-size:10px}
.dshc-text{margin:0; font-size:12.5px; line-height:1.55; word-break:break-word}
.dshc-acts{display:flex; gap:6px; flex-wrap:wrap; margin-top:8px}
.dshc-btn{
  font:inherit; font-size:11.5px; padding:4px 11px; border-radius:999px; cursor:pointer;
  border:1px solid var(--dshc-line); background:#FCF8F2; color:var(--dshc-ink); transition:.15s;
}
.dshc-btn:hover{background:#F4EDE2}
.dshc-btn.primary{background:var(--dshc-tan); border-color:var(--dshc-tan); color:#fff}
.dshc-btn.primary:hover{background:var(--dshc-tan-d); border-color:var(--dshc-tan-d)}
.dshc-close{
  position:absolute; top:5px; right:6px; width:20px; height:20px; border:0; border-radius:50%;
  background:transparent; color:var(--dshc-muted); cursor:pointer; font-size:14px; line-height:1;
}
.dshc-close:hover{background:#F4EDE2}
.dshc-edit{display:flex; gap:6px; margin-top:8px; align-items:center; flex-wrap:wrap}
.dshc-edit input{
  font:inherit; font-size:11.5px; padding:4px 6px; border:1px solid var(--dshc-line);
  border-radius:7px; color:var(--dshc-ink); background:#fff;
}

.dshc-badge{display:none}

/* 快捷键：悬停/聚焦宠物时从头顶浮出，失焦隐藏 */
.dshc-quickbar{
  position:absolute; left:50%; bottom:102px; transform:translateX(-50%) translateY(6px);
  display:flex; align-items:center; gap:0; padding:2px 3px;
  background:rgba(255,255,255,.94); border:1px solid var(--dshc-line); border-radius:999px;
  box-shadow:0 4px 16px rgba(80,60,40,.14); backdrop-filter:blur(6px);
  opacity:0; pointer-events:none; transition:opacity .16s ease, transform .16s ease;
  white-space:nowrap; z-index:4;
}
.dshc-quickbar[data-show="1"]{opacity:1; pointer-events:auto; transform:translateX(-50%) translateY(0)}
.dshc-quick{
  font:inherit; font-size:9px; line-height:1; padding:3px 5px; border-radius:999px;
  border:1px solid transparent; background:transparent; color:var(--dshc-muted); cursor:pointer;
}
.dshc-quick:hover,.dshc-quick:focus-visible{background:#F6EFE4; color:var(--dshc-ink); outline:none}
.dshc-quick:disabled{opacity:.35; cursor:not-allowed}
.dshc-quick:disabled:hover,.dshc-quick:disabled:focus-visible{background:transparent; color:var(--dshc-muted)}
.dshc-quick.strong{color:var(--dshc-tan-d); font-weight:600}

.dshc-panel{
  position:absolute; right:0; bottom:78px; width:266px; pointer-events:auto;
  background:#fff; border:1px solid var(--dshc-line); border-radius:14px;
  box-shadow:0 10px 30px rgba(80,60,40,.18); padding:12px; max-height:330px; overflow:auto;
}
.dshc-panel h4{margin:0 0 10px; font-size:12.5px; display:flex; justify-content:space-between; align-items:center}
.dshc-panel h4 button{border:0; background:none; color:var(--dshc-muted); cursor:pointer; font:inherit; font-size:11px}
.dshc-row{display:flex; justify-content:space-between; align-items:center; gap:10px; padding:5px 0; font-size:11.5px}
.dshc-row input[type="time"],.dshc-row input[type="number"],.dshc-row input[type="text"]{
  font:inherit; font-size:11px; width:74px; padding:2px 5px; border:1px solid var(--dshc-line);
  border-radius:6px; color:var(--dshc-ink); background:#fff;
}
.dshc-switch{
  width:34px; height:19px; border-radius:999px; border:1px solid var(--dshc-line);
  background:#EDE6DB; position:relative; cursor:pointer; transition:.18s; flex:none;
}
.dshc-switch:after{content:""; position:absolute; top:2px; left:2px; width:13px; height:13px; border-radius:50%; background:#fff; transition:.18s; box-shadow:0 1px 2px rgba(0,0,0,.15)}
.dshc-switch[data-on="1"]{background:var(--dshc-tan); border-color:var(--dshc-tan)}
.dshc-switch[data-on="1"]:after{left:17px}
.dshc-note{font-size:10.5px; color:var(--dshc-muted); margin:8px 0 0; line-height:1.6}
.dshc-sep{height:1px; background:#F3EDE3; margin:10px 0}
.dshc-reading{list-style:none; margin:6px 0 0; padding:0; display:flex; flex-direction:column; gap:6px}
.dshc-reading li{font-size:10.5px; background:#FBF7F0; border:1px solid #F1E9DC; border-radius:8px; padding:6px 8px; color:#5E544A; word-break:break-word}
.dshc-reading li b{display:block; color:var(--dshc-ink); font-weight:600; margin-bottom:2px; font-size:11px}
.dshc-reading li em{font-style:normal; color:var(--dshc-tan-d)}
.dshc-mini{font:inherit; font-size:10.5px; padding:3px 8px; border-radius:999px; border:1px solid var(--dshc-line); background:#fff; cursor:pointer; color:var(--dshc-muted)}
.dshc-mini:hover{color:var(--dshc-ink)}
.dshc-warn{background:#FFF8EC; border:1px solid #F0DFC0; border-radius:8px; padding:7px 9px; font-size:10.5px; color:#7A6344; margin-top:8px}
.dshc-empty{font-size:10.5px; color:var(--dshc-muted); padding:6px 0}
.dshc-meta{
  margin-top:6px; padding-top:6px; border-top:1px dashed #F0E7D9;
  font-size:10.5px; color:#8A7763; word-break:break-word;
}
.dshc-quick{position:relative}
.dshc-dot{
  position:absolute; top:1px; right:1px; width:5px; height:5px; border-radius:50%;
  background:#E05A47; display:block;
}
.dshc-panel.dshc-billing{width:280px}
.dshc-balance{
  background:linear-gradient(135deg,#FFF8EC,#FFFDF8); border:1px solid #F1E4CF;
  border-radius:10px; padding:9px 11px; display:flex; flex-direction:column; gap:1px;
}
.dshc-balance span{font-size:10.5px; color:var(--dshc-muted)}
.dshc-balance strong{font-size:20px; line-height:1.2; color:var(--dshc-tan-d); font-weight:700}
.dshc-balance em{font-style:normal; font-size:10px; color:var(--dshc-muted)}
.dshc-bill-grid{display:grid; grid-template-columns:1fr 1fr; gap:6px; margin-top:8px}
.dshc-bill-grid div{
  background:#FBF7F0; border:1px solid #F1E9DC; border-radius:8px;
  padding:5px 7px; display:flex; flex-direction:column; gap:1px;
}
.dshc-bill-grid span{font-size:9.5px; color:var(--dshc-muted)}
.dshc-bill-grid b{font-size:11.5px; color:var(--dshc-ink); font-weight:600}
.dshc-bill-foot{
  display:flex; justify-content:space-between; gap:8px; flex-wrap:wrap;
  font-size:10px; color:var(--dshc-muted); margin-top:7px;
}
.dshc-row input[type="password"]{
  font:inherit; font-size:11px; width:94px; padding:2px 5px; border:1px solid var(--dshc-line);
  border-radius:6px; color:var(--dshc-ink); background:#fff;
}
.dshc-row select{
  font:inherit; font-size:10.5px; max-width:132px; padding:2px 4px; border:1px solid var(--dshc-line);
  border-radius:6px; color:var(--dshc-ink); background:#fff;
}
.dshc-row span{display:flex; align-items:center; gap:4px; min-width:0}
.dshc-prices{margin:4px 0 8px; font-size:11px}
.dshc-prices summary{cursor:pointer; color:var(--dshc-muted); font-size:10.5px; padding:3px 0}
.dshc-price-row{display:flex; align-items:center; gap:4px; margin-top:4px}
.dshc-price-row span{width:36px; font-size:10.5px; color:var(--dshc-ink)}
.dshc-price-row input{
  flex:1; min-width:0; font:inherit; font-size:10.5px; padding:2px 4px;
  border:1px solid var(--dshc-line); border-radius:6px; color:var(--dshc-ink); background:#fff;
}
.dshc-reminders{list-style:none; margin:4px 0 8px; padding:0; display:flex; flex-direction:column; gap:6px}
.dshc-reminders li{
  display:flex; justify-content:space-between; gap:8px;
  background:#FBF7F0; border:1px solid #F1E9DC; border-radius:8px;
  padding:6px 8px; font-size:10.5px;
}
.dshc-reminders li b{display:block; font-size:11px; font-weight:600; color:var(--dshc-ink); word-break:break-word}
.dshc-reminders li em{font-style:normal; color:var(--dshc-muted); font-size:9.5px}
.dshc-reminder-ops{display:flex; align-items:center; gap:4px; flex:none}
.dshc-reminder-form{display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:6px}
.dshc-reminder-form input,.dshc-reminder-form select{
  font:inherit; font-size:12px; height:32px; padding:5px 9px; border:1px solid var(--dshc-line);
  border-radius:8px; background:#fff; color:var(--dshc-ink); min-width:0; width:100%;
}
.dshc-span2{grid-column:1 / -1}

/* ---------- 设置弹窗：大面板 + tab ---------- */
.dshc-scrim{
  position:fixed; inset:0; pointer-events:auto; z-index:5;
  background:rgba(44,33,22,.22); backdrop-filter:blur(2px);
}
.dshc-panel.dshc-settings{
  position:fixed; left:50%; top:50%; right:auto; bottom:auto;
  transform:translate(-50%,-50%); z-index:6;
  width:min(580px, calc(100vw - 32px));
  max-height:min(680px, calc(100vh - 64px));
  padding:0; display:flex; flex-direction:column; overflow:hidden;
  border-radius:16px; box-shadow:0 24px 64px rgba(60,45,30,.28);
}
.dshc-panel-head{
  display:flex; justify-content:space-between; align-items:center;
  padding:14px 18px 6px; flex:none;
}
.dshc-panel-head h4{margin:0; font-size:14px; color:var(--dshc-ink)}
.dshc-panel-head button{
  font:inherit; font-size:12px; border:0; background:none; color:var(--dshc-muted);
  cursor:pointer; padding:4px 6px; border-radius:6px;
}
.dshc-panel-head button:hover{background:#F4EDE2; color:var(--dshc-ink)}
/* 收起按钮：给足命中区域，并补上键盘焦点环 */
.dshc-panel .dshc-panel-close{
  font:inherit; font-size:12px; min-height:30px; padding:5px 12px; border-radius:8px;
  border:1px solid transparent; background:none; color:var(--dshc-muted); cursor:pointer;
}
.dshc-panel .dshc-panel-close:hover{background:#F4EDE2; color:var(--dshc-ink)}
.dshc-panel .dshc-panel-close:focus-visible{
  outline:2px solid var(--dshc-tan); outline-offset:2px;
}
.dshc-tabs{display:flex; gap:4px; padding:4px 14px 0; flex:none; border-bottom:1px solid #F3EDE3}
.dshc-tab{
  font:inherit; font-size:12.5px; padding:8px 16px; cursor:pointer; margin-bottom:-1px;
  border:1px solid transparent; border-bottom:0; border-radius:9px 9px 0 0;
  background:none; color:var(--dshc-muted);
}
.dshc-tab:hover{color:var(--dshc-ink); background:#FBF7F0}
.dshc-tab[data-on="1"]{
  color:var(--dshc-tan-d); font-weight:600; background:#FFF8EC;
  border-color:#F1E4CF; border-bottom-color:#FFF8EC;
}
.dshc-tab-body{padding:14px 20px 20px; overflow:auto; flex:1; min-height:0; overscroll-behavior:contain}
.dshc-panel.dshc-settings .dshc-row{padding:8px 0; font-size:12.5px; gap:14px}
.dshc-panel.dshc-settings .dshc-row input[type="time"],
.dshc-panel.dshc-settings .dshc-row input[type="number"],
.dshc-panel.dshc-settings .dshc-row input[type="text"],
.dshc-panel.dshc-settings .dshc-row input[type="password"],
.dshc-panel.dshc-settings .dshc-row select{
  font:inherit; font-size:12px; height:32px; padding:5px 9px; border-radius:8px;
  border:1px solid var(--dshc-line); background:#fff; color:var(--dshc-ink);
}
.dshc-panel.dshc-settings .dshc-row input[type="number"]{width:110px}
.dshc-panel.dshc-settings .dshc-row input[type="time"]{width:120px}
.dshc-panel.dshc-settings .dshc-row select{max-width:none; flex:1; min-width:0}
.dshc-field{display:flex; flex-direction:column; gap:6px; padding:8px 0}
.dshc-field > label{font-size:12.5px; color:var(--dshc-ink)}
.dshc-field > input,.dshc-field > select{
  width:100%; height:34px; font:inherit; font-size:12px; padding:6px 10px;
  border:1px solid var(--dshc-line); border-radius:8px; background:#fff; color:var(--dshc-ink);
}
.dshc-hint{font-size:10.5px; color:var(--dshc-muted); line-height:1.5}
.dshc-unit{font-style:normal; font-size:11px; color:var(--dshc-muted); margin-right:2px}
.dshc-row-hint{margin:-2px 0 8px}
.dshc-inline{display:flex; align-items:center; gap:8px}
.dshc-inline > input{
  flex:1; min-width:0; height:34px; font:inherit; font-size:12px; padding:6px 10px;
  border:1px solid var(--dshc-line); border-radius:8px; background:#fff; color:var(--dshc-ink);
}
.dshc-inline > input[type="number"]{flex:none; width:90px}
.dshc-note-top{margin:0 0 6px}
.dshc-form-title{font-size:12.5px; font-weight:600; color:var(--dshc-ink); margin:2px 0 4px}
.dshc-weekdays{display:flex; flex-wrap:wrap; align-items:center; gap:6px}
.dshc-weekday{
  font:inherit; font-size:11px; padding:5px 9px; border-radius:999px; cursor:pointer;
  border:1px solid var(--dshc-line); background:#fff; color:var(--dshc-muted);
}
.dshc-weekday[data-on="1"]{background:var(--dshc-tan); border-color:var(--dshc-tan); color:#fff}
.dshc-form-actions{display:flex; justify-content:flex-end; gap:8px; margin-top:2px}
.dshc-panel.dshc-settings .dshc-switch{width:40px; height:22px}
.dshc-panel.dshc-settings .dshc-switch:after{width:16px; height:16px}
.dshc-panel.dshc-settings .dshc-switch[data-on="1"]:after{left:20px}
.dshc-panel.dshc-settings .dshc-mini{font-size:11.5px; padding:5px 12px}
.dshc-panel.dshc-settings .dshc-reminders li{padding:8px 10px; font-size:11.5px}
.dshc-panel.dshc-settings .dshc-reminders li b{font-size:12px}
.dshc-panel.dshc-settings .dshc-reminders li em{font-size:10.5px}
.dshc-panel.dshc-settings .dshc-reading li{font-size:11.5px}
.dshc-panel.dshc-settings .dshc-reading li b{font-size:11.5px}
.dshc-panel.dshc-settings .dshc-price-row input{height:32px; font-size:12px}
.dshc-panel.dshc-settings .dshc-prices{margin:8px 0 4px; font-size:12px}
.dshc-panel.dshc-settings .dshc-prices summary{font-size:11.5px}
.dshc-panel.dshc-settings .dshc-price-row span{width:44px; font-size:11.5px}
.dshc-advanced{margin-top:8px; border-top:1px solid #F3EDE3; padding-top:10px}
.dshc-advanced summary{cursor:pointer; color:var(--dshc-muted); font-size:11.5px; padding:2px 0}
.dshc-advanced[open] summary{color:var(--dshc-ink); margin-bottom:4px}
.dshc-advanced .dshc-field{padding-top:4px}
.dshc-panel.dshc-settings .dshc-note{font-size:11px; margin-top:10px}
.dshc-panel.dshc-settings .dshc-warn{font-size:11px; margin-top:10px}
@media (max-width:760px){
  .dshc-root{transform:scale(.85); transform-origin:bottom left}
  .dshc-root[data-panel="settings"]{transform:none}
  .dshc-panel.dshc-settings{width:calc(100vw - 20px); max-height:calc(100vh - 24px)}
}
`
