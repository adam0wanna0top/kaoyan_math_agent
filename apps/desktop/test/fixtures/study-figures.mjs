/**
 * 9 道验收题（产品文档 figure-syllabus）的样例图。
 *
 * 这是人写的“标准写法”，用来测“说明 → 图”这一段，也当提示词里格式的对照。
 * 它不代表真实模型写得出这样的图。
 */
export const SYLLABUS_FIGURES = {
  tangent: `{
    "kind": "plane", "title": "y=ln x 的切线",
    "params": [{"name": "a", "label": "切点 x", "value": 1.5, "min": 0.3, "max": 5, "snap": ["e", 1]}],
    "defs": ["f(x)=ln(x)", "k=f'(a)"],
    "view": {"x": [-1.5, 6], "y": [-2.5, 2.5]},
    "items": [
      {"type": "curve", "y": "f(x)", "color": "black", "label": "y=ln x"},
      {"type": "line", "through": ["a", "f(a)"], "slope": "k", "color": "green", "drag": "a"},
      {"type": "point", "at": [0, 0], "color": "pink"},
      {"type": "point", "at": ["a", "f(a)"], "label": "P", "drag": "a"}
    ],
    "readouts": [
      {"text": "切点 ({a}, {f(a)})，斜率 {k}", "color": "green"},
      {"text": "切线过原点", "else": "切线与 y 轴交于 (0, {f(a)-1})，没过原点", "when": "abs(f(a)-1)<0.005"}
    ],
    "spots": [{"label": "过原点", "set": {"a": "e"}}]
  }`,
  asymptote: `{
    "kind": "plane", "title": "y=x^3/(x-1)^2 的图形",
    "params": [{"name": "a", "label": "x", "value": 3, "min": -4, "max": 8, "snap": [0, 3]}],
    "defs": ["f(x)=x^3/(x-1)^2"],
    "view": {"x": [-5, 9], "y": [-6, 14]},
    "items": [
      {"type": "curve", "y": "f(x)", "color": "black"},
      {"type": "line", "x": 1, "dash": true, "color": "gray", "label": "x=1"},
      {"type": "line", "y": "x+2", "dash": true, "color": "gray", "label": "y=x+2"},
      {"type": "line", "through": ["a", "f(a)"], "slope": "f'(a)", "color": "green"},
      {"type": "point", "at": [0, 0], "label": "拐点", "color": "pink"},
      {"type": "point", "at": [3, "27/4"], "label": "极小", "color": "blue"},
      {"type": "point", "at": ["a", "f(a)"], "drag": "a"}
    ],
    "readouts": [
      {"text": "点 ({a}, {f(a)})，切线斜率 {f'(a)}", "color": "green"},
      {"text": "这里是凹的（向上弯）", "else": "这里是凸的（向下弯）", "when": "f''(a)>0"}
    ],
    "spots": [{"label": "极小值点", "set": {"a": 3}}, {"label": "拐点", "set": {"a": 0}}]
  }`,
  area: `{
    "kind": "plane", "title": "抛物线和直线围成的面积",
    "params": [{"name": "c", "label": "c", "value": 2, "min": 0, "max": 4, "snap": [2]}],
    "defs": ["x1=(1-sqrt(1+4c))/2", "x2=(1+sqrt(1+4c))/2"],
    "view": {"x": [-3, 4], "y": [-0.8, 6.5]},
    "items": [
      {"type": "region", "x": ["x1", "x2"], "lower": "x^2", "upper": "x+c", "color": "green"},
      {"type": "curve", "y": "x^2", "label": "y=x^2"},
      {"type": "line", "y": "x+c", "color": "blue", "label": "y=x+c", "drag": "c"},
      {"type": "point", "at": ["x1", "x1^2"]}, {"type": "point", "at": ["x2", "x2^2"]}
    ],
    "readouts": [{"text": "面积 {int(x+c-x^2, x, x1, x2)}", "color": "green"}, {"text": "交点 x = {x1} 和 x = {x2}"}],
    "spots": [{"label": "题目的直线 y=x+2", "set": {"c": 2}}]
  }`,
  swap: `{
    "kind": "plane", "title": "同一块区域的两种扫法", "equal": true,
    "params": [{"name": "a", "label": "竖线 x", "value": 0.4, "min": 0, "max": 1}, {"name": "b", "label": "横线 y", "value": 0.7, "min": 0, "max": 1}],
    "view": {"x": [-0.3, 1.5], "y": [-0.15, 1.2]},
    "items": [
      {"type": "region", "x": [0, 1], "lower": "x", "upper": "1", "color": "blue"},
      {"type": "curve", "y": "x", "x": [0, 1.1], "label": "y=x"},
      {"type": "segment", "from": [0, 1], "to": [1, 1], "color": "black"},
      {"type": "segment", "from": ["a", "a"], "to": ["a", 1], "color": "pink", "drag": "a", "label": "竖着扫"},
      {"type": "segment", "from": [0, "b"], "to": ["b", "b"], "color": "green", "drag": "b", "label": "横着扫"}
    ],
    "readouts": [{"text": "竖着扫：x={a} 时，y 从 {a} 到 1", "color": "pink"}, {"text": "横着扫：y={b} 时，x 从 0 到 {b}", "color": "green"}]
  }`,
  revolve: `{
    "kind": "space", "title": "绕 x 轴转一圈",
    "params": [{"name": "a", "label": "转过", "value": "2*pi/3", "min": 0, "max": "2*pi", "snap": [{"at": "2*pi", "label": "一圈"}, "pi"]}],
    "items": [{"type": "revolve", "x": [0, 4], "upper": "sqrt(x)", "lower": 0, "axis": "x", "angle": "a", "color": "blue"}],
    "readouts": [{"text": "转过 {deg(a):0}°，体积 {4*a}"}, {"text": "转满一圈是 8π ≈ {8*pi}"}],
    "spots": [{"label": "转满一圈", "set": {"a": "2*pi"}}, {"label": "只看平面图形", "set": {"a": 0}}]
  }`,
  saddle: `{
    "kind": "space", "title": "z=x^3+y^3-3xy",
    "params": [{"name": "p", "label": "x", "value": 1, "min": -0.6, "max": 1.6, "snap": [0, 1]}, {"name": "q", "label": "y", "value": 1, "min": -0.6, "max": 1.6, "snap": [0, 1]}],
    "defs": ["f(x,y)=x^3+y^3-3x*y"],
    "view": {"z": [-1.6, 2], "az": 20, "el": 30},
    "items": [
      {"type": "surface", "z": "f(x,y)", "x": [-0.8, 1.8], "y": [-0.8, 1.8]},
      {"type": "point", "at": [1, 1, -1], "label": "谷底", "color": "green"},
      {"type": "point", "at": [0, 0, 0], "label": "马鞍", "color": "pink"},
      {"type": "point", "at": ["p", "q", "f(p,q)"], "drag": ["p", "q"]}
    ],
    "readouts": [{"text": "({p}, {q}) 处 z = {f(p,q)}", "color": "green"}],
    "spots": [{"label": "看谷底", "set": {"p": 1, "q": 1}, "view": {"az": 20, "el": 12}}, {"label": "看马鞍", "set": {"p": 0, "q": 0}, "view": {"az": -45, "el": 14}}]
  }`,
  mean: `{
    "kind": "plane", "title": "拉格朗日中值定理",
    "params": [{"name": "t", "label": "ξ", "value": 0.6, "min": 0, "max": 2, "snap": [{"at": "2*sqrt(3)/3", "label": "2√3/3"}]}],
    "defs": ["f(x)=x^3"],
    "view": {"x": [-0.6, 2.8], "y": [-2, 9]},
    "items": [
      {"type": "curve", "y": "f(x)", "x": [0, 2], "label": "y=x^3"},
      {"type": "segment", "from": [0, 0], "to": [2, 8], "color": "blue", "label": "两端连线"},
      {"type": "line", "through": ["t", "f(t)"], "slope": "f'(t)", "color": "green"},
      {"type": "point", "at": ["t", "f(t)"], "drag": "t"}
    ],
    "readouts": [{"text": "切线斜率 {f'(t)}", "color": "green"}, {"text": "连线斜率 4，平行了", "else": "连线斜率 4，还不平行", "when": "abs(f'(t)-4)<0.02"}],
    "spots": [{"label": "平行的位置", "set": {"t": "2*sqrt(3)/3"}}]
  }`,
  plane: `{
    "kind": "space", "title": "曲面和切平面",
    "params": [{"name": "a", "label": "x_0", "value": 1, "min": -1.2, "max": 1.2, "snap": [0, 1, -1]}, {"name": "b", "label": "y_0", "value": 1, "min": -1.2, "max": 1.2, "snap": [0, 1, -1]}],
    "defs": ["c=a^2+b^2"],
    "view": {"az": -75, "el": 28},
    "items": [
      {"type": "surface", "z": "x^2+y^2", "r": [0, 1.75]},
      {"type": "plane", "at": ["a", "b", "c"], "normal": ["2a", "2b", -1], "size": 1.9},
      {"type": "arrow", "from": ["a", "b", "c"], "to": ["a+0.6a", "b+0.6b", "c-0.3"], "color": "pink", "label": "n"},
      {"type": "segment", "from": ["a", "b", "c"], "to": ["a", "b", 0], "color": "gray", "width": 1.3, "dash": true},
      {"type": "point", "at": ["a", "b", "c"], "label": "P", "drag": ["a", "b"]}
    ],
    "readouts": [{"text": "切点 ({a}, {b}, {c})"}, {"text": "切平面 {2a}x + {2b}y − z = {c}", "color": "green"}],
    "spots": [{"label": "(1, 1, 2)", "set": {"a": 1, "b": 1}}, {"label": "碗底", "set": {"a": 0, "b": 0}}]
  }`,
  volume: `{
    "kind": "space", "title": "锥面和抛物面围成的立体",
    "params": [{"name": "h", "label": "截面高 z", "value": 1, "min": 0, "max": 2, "snap": [1]}],
    "defs": ["r=if(h<=1, h, sqrt(2-h))"],
    "view": {"az": 30, "el": 16},
    "items": [
      {"type": "surface", "z": "sqrt(x^2+y^2)", "r": [0, 1], "color": "blue"},
      {"type": "surface", "z": "2-x^2-y^2", "r": [0, 1], "color": "green"},
      {"type": "circle", "center": [0, 0, 1], "r": 1, "color": "pink", "label": "交线"},
      {"type": "region", "r": [0, 1], "color": "olive"},
      {"type": "circle", "center": [0, 0, 0], "r": 1, "color": "olive", "width": 1.8, "label": "投影"},
      {"type": "circle", "center": [0, 0, "h"], "r": "r", "color": "black", "width": 1.6}
    ],
    "readouts": [{"text": "z={h} 处截面半径 {r}，面积 {pi*r^2}"}, {"text": "体积 5π/6 ≈ {5*pi/6}"}],
    "spots": [{"label": "从正上方看投影", "view": {"az": 30, "el": 85}}, {"label": "从侧面看", "view": {"az": 30, "el": 0}}]
  }`,
};
