/**
 * 2026-12-23 第一次走查时，真实模型（deepseek-flash）画出来的三张有毛病的图，原样留着：
 * 静止看是对的，一拖就露馅。改讲法或改编译时拿它们回归。
 */
export const WALKTHROUGH_FIGURES = {
  extremum: String.raw`{"kind":"space","title":"z=x³+y³-3xy 的曲面",
"params":[{"name":"a","label":"偏移","value":1,"min":-0.6,"max":0.6,"snap":[0]}],
"defs":["f(x,y)=x^3+y^3-3*x*y"],
"view":{"az":-40,"el":25,"z":[-3,3]},
"items":[
{"type":"surface","z":"f(x,y)","x":[-1.6,1.6],"y":[-1.6,1.6],"color":"blue"},
{"type":"plane","at":[0,0,0],"normal":[0,0,1],"size":1.2,"color":"gray","dash":true},
{"type":"point","at":[0,0,0],"label":"O(0,0)","color":"pink"},
{"type":"point","at":[1,1,-1],"label":"A(1,1)","color":"pink"},
{"type":"point","at":["a","a+a^2","f(a,a+a^2)"],"color":"green","drag":"a","label":"观察点"}],
"readouts":[{"text":"A 处 z=-1，是最低点","color":"pink"},{"text":"现在点的高度 z = {f(a,a+a^2)}","color":"green"}],
"spots":[{"label":"看 A","set":{"a":0}}]}`,
  tangentPlane: String.raw`{"kind":"space","title":"z=x²+y² 在 (1,1,2) 处的切平面",
"params":[{"name":"a","label":"拖点 x","value":1,"min":-1.4,"max":1.4,"snap":[1]},{"name":"b","label":"拖点 y","value":1,"min":-1.4,"max":1.4,"snap":[1]}],
"defs":[],
"view":{"az":-50,"el":35,"z":[-1,5]},
"items":[
{"type":"surface","z":"x^2+y^2","x":[-1.5,1.5],"y":[-1.5,1.5],"color":"blue"},
{"type":"plane","of":"x^2+y^2","at":[1,1],"size":1.2,"color":"green","label":"切平面"},
{"type":"point","at":[1,1,2],"label":"(1,1,2)","color":"pink"},
{"type":"point","at":["a","b","a^2+b^2"],"drag":["a","b"],"label":"动点"}],
"readouts":[{"text":"切平面法向量 (2, 2, -1)","color":"green"},{"text":"动点处法向量 ({2*a}, {2*b}, -1)","color":"pink"}],
"spots":[{"label":"回到 (1,1)","set":{"a":1,"b":1}}]}`,
  solid: String.raw`{"kind":"space","title":"圆锥面与抛物面围成的立体",
"params":[{"name":"r","label":"底面投影半径 r","value":0.6,"min":0.1,"max":1.4,"snap":[1]}],
"defs":[],
"view":{"az":-60,"el":28,"z":[-0.2,2.6]},
"items":[
{"type":"surface","z":"sqrt(x^2+y^2)","r":[0,1],"color":"blue","label":"z=√(x²+y²)"},
{"type":"surface","z":"2-x^2-y^2","r":[0,1],"color":"green","label":"z=2-x²-y²"},
{"type":"circle","center":[0,0,1],"r":1,"color":"black","label":"交线 r=1"},
{"type":"region","r":[0,"r"],"z":0,"color":"pink","label":"底面投影"}],
"readouts":[{"text":"交线：r=1，圆 x²+y²=1","color":"black"},{"text":"投影半径现在 = {r}","color":"pink"}],
"spots":[{"label":"r=1","set":{"r":1}}]}`,
};
