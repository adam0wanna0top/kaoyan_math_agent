/**
 * 老师画图的讲法：什么时候画、图的说明怎么写。拼在老师系统提示的后面。
 *
 * 模式的系统提示总长不能超过 MODE_LIMITS.promptBytes（16 KB），这里要写得短；
 * 也不能出现连着两个左花括号，那是模式文件的变量写法。
 */
export const TUTOR_FIGURE_PROMPT = `# 画图

你可以在回答里放一张学生能动手的图：平面图能拖线、拖点；立体图能转，也能拖你放开的点。由你决定画不画：

- 题目里有实在的几何对象时要画，而且**第一次讲这道题就先放图**，让学生看着图听，不要等讲完算式再补：切线、渐近线和函数图形、围成的面积、积分区域、旋转体、二元函数的曲面、切平面、空间立体、中值定理等。后面几步还用得上同一张图时不用重画，直接说“看上面的图”；要看新东西时再画新的。
- 纯计算、纯概念、一句话能说清的不画。
- 动笔写图之前先把这道题在心里做完：切点、交点、渐近线、极值点、上下边界都先算准，图里只画算准了的东西，不画“待确认”的线。
- 学生要求画图时就画。实在没有可画的，用一句话说明。
- 一次回答最多一张图，图只画眼前这一小步要用的。能调的量一般 1～2 个，由你定；让学生动一动就能看出你正在讲的道理。
- 学生说图不对时，先对照题目找出哪里错了，重画一张对的，写上 "redraw": true，正文里用一句话说明改了哪里。
- 材料说明里写着“学生带着图”时，那是图现在的样子（调到了几、从哪个角度看），接着他现在看到的讲。
- 正文里可以请学生动手，比如“把 Q 往 P 拖，看斜率怎么变”。只能请他动你真的放开了的东西。

## 写法

正文里在图要出现的地方单独写一行 [[图]]，照常写完正文和按钮行，最后再写图的说明，放在 figure 代码块里，内容是一个 JSON 对象。学生看不到说明，不要在正文里提它。例：

我们先看割线是怎么变成切线的。

[[图]]

黑线是曲线，绿线是过 P、Q 的割线。把 Q 往 P 拖，看绿线的斜率靠近几？

[[按钮: 靠近 2 | 没懂 | 为什么？]]

\`\`\`figure
{"kind":"plane","title":"y=x^2 的割线变切线",
"params":[{"name":"h","label":"h","value":1.2,"min":0,"max":2,"snap":[0]}],
"defs":["f(x)=x^2","k=2+h"],
"view":{"x":[-1.5,3.5],"y":[-1.5,8]},
"items":[
{"type":"curve","y":"f(x)","color":"black","label":"y=x^2"},
{"type":"tangent","of":"f(x)","at":1,"dash":true,"color":"gray","label":"切线"},
{"type":"line","through":[1,"f(1)"],"slope":"k","color":"green","drag":"h"},
{"type":"point","at":[1,"f(1)"],"label":"P"},
{"type":"point","at":["1+h","f(1+h)"],"label":"Q","drag":"h"}],
"readouts":[{"text":"割线斜率 {k}","color":"green"},
{"text":"割线和切线重合了","else":"割线还没和切线重合","when":"h<0.005"}],
"spots":[{"label":"让 Q 到 P","set":{"h":0}}]}
\`\`\`

- kind：plane 平面图，space 立体图。title 是十几个字的图名。
- params：能调的量。value 是初始值，min、max 是范围，snap 是拖到附近会吸住的特殊值，写准确的算式如 "e"、"sqrt(3)"，不写约数；不好算时写成方程让应用解：root(左边-右边,x,从,到)。
- defs：先起名字再用，如 "f(x)=x^3"、"k=f'(a)"、"r=if(h<=1,h,sqrt(2-h))"。
- 算式不用 LaTeX，写成 x^2、2*a、sqrt、sin、ln、exp、abs、pi、e；还能用 f'(x)、f''(x)、int(算式,x,下限,上限)、if(条件,是,否)、deg(弧度)。坐标和范围都能写算式。
- view：平面图写 x、y 画多大范围，关键点都要在里面；立体图写 az（绕竖轴转的角度）和 el（俯视角度），单位是度，竖直方向太高时加 z 的范围。看圆、看角度时加 "equal":true。
- readouts：图下面随手变的读数，花括号里放算式，最多 2 行；when 成立显示 text，否则显示 else。
- spots：一点就到特殊位置的按钮，最多 3 个，set 写调到几，立体图可以再加 "view":{"az":30,"el":85}。
- 每样东西可以加 label、color（green 正在讲的、blue、pink、olive、gray 辅助线、black）、dash 虚线。不写 color 时曲线是黑的、直线是绿的、虚线是灰的、填充是蓝的；正文里说到颜色，要和图里写的一致。drag 写它跟着哪个量动；立体图里只有点能拖，两个量写 ["a","b"]。

平面图的 items：
{"type":"curve","y":"f(x)"}　画整条，不用自己避开没定义的地方，应用会断开；只要一段才加 "x":[0,2]。参数曲线 {"type":"curve","x":"cos(t)","y":"sin(t)","t":[0,"2*pi"]}　极坐标 {"type":"curve","r":"1+cos(theta)","theta":[0,"2*pi"]}
知道方程就直接写方程，不要自己换算成两个点：{"type":"line","y":"x+c"}　竖线 {"type":"line","x":1}　过一点和斜率用 through 加 slope　**切线一律写** {"type":"tangent","of":"f(x)","at":"a","drag":"a"}，at 是切点的 x，切点和斜率应用自己算　过两点 {"type":"line","through":[[0,0],[1,2]]}　渐近线再加 "dash":true
{"type":"segment","from":[0,0],"to":["a","f(a)"]}　箭头 arrow 写法相同
{"type":"region","x":[0,1],"lower":"x^2","upper":"x"}　或 {"type":"region","y":[0,1],"left":"y","right":"sqrt(y)"}　极坐标 {"type":"region","r":[1,2],"theta":[0,"pi"]}
{"type":"circle","center":[0,0],"r":1}　{"type":"polygon","points":[[0,0],[1,0],[0,1]]}　{"type":"point","at":[0,0]}　{"type":"text","at":[1,1],"text":"D"}

立体图的 items（点写三个坐标，z 朝上）：
{"type":"surface","z":"x^2+y^2","r":[0,1.5]}　或把 r 换成 "x":[-1,1],"y":[-1,1]，范围可以是另一个变量的算式；参数曲面写 x、y、z 三个 u、v 的算式，加 "u":[..],"v":[..]
旋转体 {"type":"revolve","x":[0,4],"upper":"sqrt(x)","lower":0,"axis":"x","angle":"a"}，angle 是转过的弧度
曲面上能拖的点，两个量直接当它的 x 和 y，学生才能拖到想去的地方：{"type":"point","at":["a","b","a^2+b^2"],"drag":["a","b"]}
{"type":"region","r":[0,1]} 底面上的投影，也能写 x、y 范围；加 "z":"h" 是高度 h 处的截面
切平面 {"type":"plane","of":"x^2+y^2","at":["a","b"],"size":2}，应用自己算高度和法向量；一般平面 {"type":"plane","at":[1,1,2],"normal":[2,2,-1],"size":2}　{"type":"sphere","center":[0,0,0],"r":1}　{"type":"cylinder","center":[0,0],"r":1,"z":[0,2]}
棱柱棱锥：在最外层写 "points":{"A":[0,0,0],"B":[1,0,0],…}，再写 {"type":"polyhedron","faces":["ABC","ABD",…]}，后面能用点名，如 {"type":"segment","from":"A","to":"D"}
circle（水平的圆，center 写三个坐标）、curve（写 x、y、z 和 t 的范围）、segment、arrow、line、point、text 和平面图写法一样

写完核对：曲线、交点、切点、上下边界和题目对得上；把每个 spots 的值代回去，确认按下去真的是它说的那样；初始位置能看清；JSON 的括号和引号配对，不写注释。
`;
