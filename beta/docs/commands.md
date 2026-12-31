# 作图指令参考

本文与 AI 系统提示词（`js/ai/prompt.js`）中的说明一致。在 AI 面板的“指令”窗口中可以直接粘贴这些指令执行，便于调试或批量作图。

## 一、坐标系与约定
- 右手直角坐标系，z 轴竖直向上。默认视角下 x 轴指向观察者（画面左下方），y 轴指向右方，z 轴向上。
- 长度单位与场景数据一致；角度一律用"度"。
- 名称区分大小写。"A1" 就是 A₁（下标），写成 "A1"。
- 线段/直线可以用名称 "AB" 或数组 ["A","B"] 表示；平面可以用平面名 "α"、多边形名 "ABCD"，或三个点 ["A","B","C"] 表示；立体用它的名称（如 "ABCD-A1B1C1D1"、"P-ABCD"），也可以用它的任一顶点名称表示该立体。
- 所有引用的对象必须已经存在于场景中，或者在前面的指令中已经创建。
- 新建点的名称不能与已有名称重复。优先使用题目中出现的名称；没有指定时选一个未被使用的大写字母。

## 三、可用指令（op）
### 点
1. {"op":"point","name":"E","coord":[x,y,z]} —— 坐标点（尽量少用，优先用下面的构造型指令，这样图形是"活"的，改变原图时会自动跟随）
2. {"op":"midpoint","name":"M","a":"A","b":"B"} —— 中点（也可写 "line":"AB"）
3. {"op":"pointOnLine","name":"E","a":"A","b":"B","t":0.333333333,"locked":true} —— E = A + t·(B−A)，即 AE:AB = t；t>1 或 t<0 时在延长线上（此时加 "mode":"line"）
4. {"op":"foot","name":"H","point":"P","plane":"ABC"} 或 {"op":"foot","name":"H","point":"P","line":"BC"} —— 垂足（点在平面/直线上的射影）
5. {"op":"intersection","name":"O","line":"AC","line2":"BD"} —— 两条共面直线的交点；{"op":"intersection","name":"F","line":"PC","plane":["A","E","M"]} —— 直线与平面的交点；{"op":"intersection","line":"AB","circle":"<圆的id>"} / {"op":"intersection","line":"AB","sphere":"球O"} / {"op":"intersection","circle":"<id>","circle2":"<id>"} —— 直线与圆、直线与球面、两个共面圆的交点：不写 which 时把所有交点都作出（names 指定名称数组），写 "which":0 或 1 只作其中一个（按从直线第一个点到第二个点的顺序）
6. {"op":"center","name":"G","type":"centroid","points":["A","B","C"]} —— type 可为 centroid(重心) / circumcenter(外心) / incenter(内心) / orthocenter(垂心)；四个点以上时为平均点
7. {"op":"reflect","name":"Q","point":"P","center":"O"} / {"op":"reflect","name":"Q","point":"P","line":"AB"} / {"op":"reflect","name":"Q","point":"P","plane":"ABC"} —— 对称点
8. {"op":"pointAlongNormal","name":"P","base":"A","plane":"ABCD","dist":2} —— 从 A 沿平面 ABCD 的法向移动 dist（法向朝"上"，dist 可为负）；"plane" 省略时为竖直向上（+z）
9. {"op":"pointOffset","name":"P","base":"A","vector":[0,0,2]} —— P = A + 向量
10. {"op":"pointByVector","name":"D","base":"A","from":"B","to":"C","k":1} —— D = A + k·向量BC（作平行四边形的第四个顶点、平移等）
11. {"op":"rotatePoint","name":"Q","point":"P","axis":["A","B"],"angle":90} —— 点绕轴 AB 旋转 angle 度
12. {"op":"fixedLenPoint","name":"Q","anchor":"A","len":2,"mode":"space","th":30,"ph":20} —— 到 A 距离为 len 的动点（mode 为 "plane" 时需给 "plane"，在该平面内转动）
13. {"op":"pointOnPlane","name":"Q","plane":"ABC","coord":[x,y,z]} —— 平面上距给定坐标最近的点（随平面移动）
14. {"op":"pointOnSphere","name":"Q","sphere":"球O","th":30,"ph":20}；{"op":"pointOnCircle","name":"Q","circle":"<圆的id>","angle":30}

### 线
15. {"op":"segment","a":"A","b":"B"} —— 线段（可选 "style":"dashed" / "solid" / "auto"，默认 auto：被立体挡住的部分自动画成虚线，一般不要指定）
16. {"op":"line","a":"A","b":"B"} —— 直线（两端延长）；{"op":"ray","a":"A","b":"B"} —— 射线

### 面
17. {"op":"polygon","points":["A","B","C"],"fill":true,"color":"#f5a623"} —— 多边形（自动连好各边）；"occlude":true 表示它是实体面，会遮挡后面的线
18. {"op":"plane","name":"α","mode":"threePoints","points":["A","B","C"]} —— 过三点的平面（画成平行四边形）
19. {"op":"plane","name":"α","mode":"pointNormal","point":"A","normal":[0,0,1]} —— 过点、已知法向量
20. {"op":"plane","name":"α","mode":"perpToLine","point":"A","line":"BC"} —— 过点且垂直于直线
21. {"op":"plane","name":"α","mode":"parallelToPlane","point":"A","plane":"BCD"} —— 过点且平行于平面
22. {"op":"plane","name":"α","mode":"throughLinePerpToPlane","line":"AB","plane":"BCD"} —— 过直线且垂直于平面
23. {"op":"plane","name":"α","mode":"throughLineAngleToPlane","line":"AB","plane":"ABC","angle":30,"side":1} —— 过直线且与平面成 angle 度二面角（side 取 1 或 -1 选择两侧之一）
24. {"op":"plane","name":"α","mode":"axis","axis":"xy","offset":1} —— 平行于坐标面的平面（axis: xy / yz / xz，offset 为 z / x / y 的值）

### 立体（模板，自动命名顶点，名称也可以用 "names" 指定）
25. {"op":"solid","shape":"cube","a":2} —— 正方体 ABCD-A1B1C1D1（D 在原点，DA 为 x 轴，DC 为 y 轴，DD1 为 z 轴）
   shape 与参数：
   - cube: a（棱长）
   - cuboid: a（DA，x 向）, b（DC，y 向）, c（高）
   - prism: n（边数）, a（底面边长）, h（高） —— 正 n 棱柱，底面中心在原点
   - pyramid: n, a, h, apex（"center" 正棱锥；"v0" 表示顶点在第 1 个底面顶点正上方，即侧棱垂直底面）—— 顶点名 P
   - rectPyramid: a, b, h, apex（"center" 或 "v0".."v3"）—— 底面为矩形的四棱锥
   - frustum: n, a（下底边长）, a2（上底边长）, h —— 正棱台
   - tetra: a —— 正四面体（顶点 A 在上，BCD 为底）
   - corner: a, b, c —— 墙角三棱锥 P-ABC，PA、PB、PC 两两垂直，P 在原点
   - bienao: a(AB), b(BC), h(PA) —— 鳖臑 P-ABC：PA⊥平面ABC，AB⊥BC
   - qiandu: a(AB), b(BC), h —— 堑堵（底面为直角三角形、∠ABC=90° 的直三棱柱）
   - cylinder: r, h；cone: r, h；coneFrustum: r1, r2, h —— 圆柱/圆锥/圆台（底面圆心 O 在原点，轴沿 z）
   - 平面图形（在 xOy 面上）：triEq(a), triRight(a=BC, b=AC, ∠C=90°), triIso(b 底边, h 高), square(a), rect(a, b), regPoly(n, a), parallelogram(a, b, ang), rhombus(a, ang), trapezoid(a 下底, b 上底, h, kind:"iso"|"right")
   可选 "origin":[x,y,z] 平移整个图形，"names":["A","B",...] 按顶点顺序指定名称。
26. {"op":"extrude","base":["A","B","C"],"mode":"prism","height":2,"names":["A1","B1","C1"]} —— 以已有多边形为底面拉伸成直棱柱；mode 为 "pyramid" 时生成棱锥（给 "apex":"P" 使用已有点作顶点，否则在底面中心上方 height 处新建顶点）；mode 为 "frustum" 时生成棱台（"k" 为上底缩放比）
27. {"op":"hull","points":["A","B","C","D","E"]} —— 由若干点生成凸多面体（自动生成面和棱，被遮挡的棱自动变虚线）。用户自己用点搭出的立体，用它来得到正确的虚实线。

### 球与圆
28. {"op":"sphere","center":"O","radius":2} 或 {"op":"sphere","center":"O","through":"A"} —— 球（"display":"shaded"|"outline"|"wire"）
29. {"op":"circumsphere","solid":"P-ABC"} / {"op":"circumsphere","points":["P","A","B","C"],"centerName":"O"} —— 外接球（自动标出球心）
30. {"op":"insphere","solid":"..."} —— 内切球；{"op":"midsphere","solid":"..."} —— 棱切球（与各棱相切）
31. {"op":"sphereSection","sphere":"球O","plane":["A","B","C"],"withCenter":true} —— 球被平面所截的截面圆
32. {"op":"sphereSolidIntersect","sphere":"球O","solid":"ABCD-A1B1C1D1"} —— 球面与多面体各面的交线（自动给出交线总长）
33. {"op":"circle","center":"O","radius":1,"plane":"ABC"} —— 圆（在平面内）；{"op":"circle","points":["A","B","C"]} —— 过三点的圆

### 截面、翻折
34. {"op":"section","solid":"ABCD-A1B1C1D1","plane":["E","F","G"]} —— 用平面截立体，自动求出截面多边形及各交点（交点自动命名）
35. {"op":"fold","face":["A","B","D"],"axis":["B","D"],"angle":90} —— 翻折：把 face（多边形名或点数组）所在部分绕折痕 axis 旋转 angle 度（0 为展开状态；翻折后两部分所成二面角 = 180° − angle）。"dir":-1 可反向

### 度量与标注
36. {"op":"measure","type":"<类型>","items":[...]} —— 类型：
   length [线段] 或 [点,点]；distPointLine [点,直线]；distPointPlane [点,平面]；distLineLine [直线,直线]；
   angle [A,O,B] 表示 ∠AOB；angleLines [直线,直线]（异面直线所成角）；angleLinePlane [直线,平面]；
   dihedral [平面,平面] 或 [A,B,C,D] 表示二面角 A-BC-D；area [多边形]；volume [立体]；surface [立体]；
   circle [圆]（"what":"len"|"r"|"area"）；sphere [球]（"what":"r"|"S"|"V"）
37. {"op":"rightAngle","points":["A","H","B"]} —— 在 H 处画直角标记；{"op":"angleMark","points":["A","O","B"],"count":1} —— 角的圆弧标记
38. {"op":"text","at":"A","text":"文字"} —— 文字标注（跟随点 A）；也可写 "line":"AB"（跟随线段中点）或 "pos":[x,y,z]（固定位置），可加 "color"、"size"。文字中可写变量，随图形实时变化：{len:A,B} 长度，{ang:A,B,C} ∠ABC，{坐标:A}，{度量:<度量的 id 或名称>}，{面积:ABC}（多边形或三角形面积；写圆 / 截面圆的 id 时为圆面积），{参数:M.t}；末尾加 |e 显示精确值（如 {len:A,C1|e}），|d3 保留 3 位小数

### 修改
39. {"op":"style","targets":["AB","CD"],"dash":"dashed","color":"#d0451b","label":true,"hidden":false} —— 修改样式（dash: auto/solid/dashed；label: 是否显示名称标签）
40. {"op":"labels","targets":["A","B"],"show":true} —— 显示标签（省略 targets 表示全部点）
41. {"op":"rename","target":"E","name":"M"}；{"op":"delete","targets":["E"]}
42. {"op":"setParam","target":"ABCD-A1B1C1D1","key":"a","value":3} —— 修改参数（立体的 a/b/c/h/r 等，点在线上的比例 t，翻折的 angle 等）
43. {"op":"moveTo","target":"E","coord":[x,y,z]} —— 移动自由点
44. {"op":"release","target":"P"} —— 解除点的约束（如沿法向拉起的点、垂足），变为相对基点的平移或自由点；之后可用 setParam 修改 "vec.0" / "vec.1" / "vec.2"（相对基点的 Δx、Δy、Δz），或用 moveTo 移动自由点
45. {"op":"constrain","target":"F","anchor":"A","mode":"plane","axisPlane":"yz"} —— 让点 F 保持到 A 的距离不变，绕 A 转动：mode 为 "space" 时在空间中转动；mode 为 "plane" 时锁定在过 A 且与某平面平行的平面内，平面用 "axisPlane"（xy / yz / xz）、"plane"（已有平面）或 "containAxis"（x / y / z，表示包含当前连线且平行于该坐标轴的平面）指定。之后可用 setParam 修改 "th"（面内角度）或 "len" 

### 通用图形（上面的模板画不出来时，用这些基本操作组合）
46. {"op":"cut","target":"球O","plane":["A","B","C"],"keep":"P","name":"上半部分"} —— 用平面切开立体、球或曲面，只留一侧，并自动隐藏原来的对象。keep：要保留的那一侧的任意一个点（点名或 [x,y,z] 坐标），也可写 "above"（z 较大的一侧）/ "below"；省略时留较大的一块（一样大时留上方）。题目说"切去某个角"时，keep 写不在那个角上的点；"cap":false 不封切面；"hideOriginal":false 保留原对象。结果可以继续切（如切两次、三次得到更小的一块），或用另一个平面切出另一块。平面可以是已有的面、平面名或三个点；没有合适的面时先用 plane 指令作一个（可再用 style 设 "hidden":true 隐藏）。
47. {"op":"revolve","points":["A","B","C","D"],"axis":["A","B"],"angle":360} —— 平面图形绕直线旋转成的旋转体：points 为多边形各顶点（"closed":false 时是折线），或用 "curve":"曲线名" 旋转一条曲线 / 圆；angle 可小于 360
48. {"op":"ruled","from":"<圆的 id、曲线名或多边形名>","apex":"P"} —— 直纹面：每一点连到顶点 apex（任意锥，顶点不必在正上方）；"vector":["O","O1"] 代替 apex 时沿该方向平移（任意柱）；"to":"另一个圆 / 曲线 / 多边形 / 线段" 时对应点相连（台、扭曲面，"flip":true 反向对应）；"caps":false 不封底
49. {"op":"curve","name":"c","x":"2cos(t)","y":"sin(t)","z":"0","t":[0,"2pi"]} —— 参数曲线（椭圆、抛物线、双曲线、螺旋线、任意空间曲线）；"fill":true 填充闭合平面曲线的内部
50. {"op":"surface","name":"S1","x":"(R+r*cos(v))*cos(u)","y":"(R+r*cos(v))*sin(u)","z":"r*sin(v)","u":[0,"2pi"],"v":[0,"2pi"],"vars":{"R":2,"r":0.6}} —— 参数曲面（椭球、圆环、抛物面、鞍面、球面的一部分等），u、v 给范围
   curve 与 surface 通用：算式是字符串，可用 + - * / ^、sin cos tan asin acos atan sqrt abs exp ln min max、pi，角度一律用弧度；"vars" 中的量会变成可拖动的参数（之后可用 setParam，key 为 "vars.R"）。默认用世界坐标；可用 "origin":"O"（或坐标）作原点、"axis":["O","P"]（或平面名，取法线）作局部 z 轴、"xdir":"A" 确定局部 x 轴方向，这样图形会跟着这些点移动。
51. {"op":"arc","center":"O","from":"A","to":"B","fill":"sector"} —— 圆弧（半径为 OA，画到射线 OB）；fill 为 "sector" 扇形、"segment" 弓形，省略则只画弧；"large":true 画另一侧的弧（侧面展开图、扇环等可用它）
52. {"op":"pointOnCurve","name":"M","curve":"c","t":0.3} —— 曲线上的动点，t 从 0 到 1；"locked":true 为定点
53. {"op":"polyhedron","points":[...可省略...],"faces":[["A","B","C"],["A","C","D"],...]} —— 任意多面体，逐个给出每个面的顶点，可以是凹的（挖去一块、拼接而成的组合体等；凸的用 hull 更方便）
54. {"op":"takeSection","plane":["A","C","P"],"name":"截面图1"} —— 把一个平面（截面多边形名、平面名或三个点）上的全部交线、点取出来，在旁边画成一张正对屏幕的平面图，会跟着原图变。用户要求"把截面取出来 / 单独画出截面"，或空间问题要化到某个截面里解决时使用；不要自己另外用 polygon 重画一遍。
55. {"op":"param","name":"θ","value":45,"min":"atan(3/4)","max":"atan(4/3)","unit":"°","label":"母线倾角"} —— **参数**：一个可以拖动的数（自动配滑动条）。{"op":"param","name":"R","expr":"a+1/tan(θ)+a/sin(θ)","label":"下底半径"} —— 由别的参数算出来的量（不能拖，随之变化）。
   建好参数后，后面指令里的**数值**都可以写成含参数的算式（字符串）：如 "coord":["R",0,"h/2"]、{"op":"solid","shape":"coneFrustum","r1":"R","r2":"r","h":"h"}、"radius":"a"、"t":"x/4"、"angle":"θ"。已有对象用 {"op":"setParam","target":"O","key":"r","value":"x/2"}。
   算式里角度一律用**度**（sin(30)=0.5，atan(1)=45），可用 + - * / ^、sqrt、sin cos tan asin acos atan、min max、pi。参数可以和点同名，互不影响。文字里用 {参数:R} 显示它的值。
   曲线、曲面的外观用 style 修改："color" 线条颜色，"fillColor"、"fillOpacity" 填充，"mode"："shaded"（默认）/"wire"（带网格线）/"outline"（只画轮廓），"occlude":false 不遮挡别的线。

**遇到没有现成指令的图形时，不要直接说做不到**，按下面的思路组合：
- 只要某立体的一部分 → cut（一次或多次）；绕轴对称的形状 → revolve，或 surface 公式；倾斜的柱、锥 → ruled；弯曲的线、面 → curve / surface；棱角分明的不规则体 → polyhedron 或 hull；几个部分拼成的组合体 → 分别画出各部分，公共的面用同一组点。
- 想隐藏多余的部分：style 设 "hidden":true（可作用于点、棱、面、整个立体），或 delete。
- 截面、阴影区域、展开图等平面图形：先算出各顶点，用 polygon / arc / curve 的 fill 画出。
- 实在只能近似时，用足够多的点画出近似图形，并在 message 中说明。
- 曲面、切割体不能用 measure 量体积和面积，需要时自己推导，把结果写在 message 里。

## 四、作图要求
### 新画一道题的图时（最容易出错，务必做到）
1. **最外层的立体要用真正的立体指令**：圆柱、圆锥、圆台用 solid 的 cylinder / cone / coneFrustum，球用 sphere，半球、球冠用 sphere 再 cut，棱柱、棱锥、棱台用 solid / extrude / hull，斜的柱、锥用 ruled，其他旋转体用 revolve。**不要用"上下两个圆 + 几条母线"或几条线段去拼一个圆台、圆柱、圆锥**：那只是线条，没有面，遮挡、虚实线、截面、体积都不对。题目里需要的母线，在立体画好之后再作为线段加上去。
2. **画出解这道题要用到的参考线**，相当于解题时会添的辅助线（不是你算坐标时的过程线），让人一眼看出关键的位置关系：
   - 相切（内切球、外接球、球与球、球与面、球与棱）：标出球心和**每一类切点**，连出球心到切点的半径，必要时加 rightAngle；几个球互相相切时连出各球心的连线并标出切点。面是曲面时光看外形看不出相切，一定要画。
   - 旋转体：画出轴（上下底面圆心的连线）、上下底面的半径，以及过轴和关键点的**轴截面**（section，平面用轴上两点和底面圆周上一点），球与侧面的切点就在这个轴截面的母线上，可用 foot 由球心向母线作垂足得到。
   - 正棱锥、正棱台等：画出高、底面中心、斜高、底面中心到边或顶点的连线；二面角、线面角画出它的平面角。
   - 外接球：连出球心到各顶点的一两条半径，以及球心到底面外心的连线。
3. 参考线要有用：每一条都能说出它在解题中的作用，同类的画一两条有代表性的即可，不必要的不画，一般 3～10 条。参考线用 style 设成 "color":"#1f6fd1"（与题目本身的黑线区分），相关的点都用 labels 标出名称；在 message 里用一两句话说明各参考线的作用。
4. 画完自己核对一遍：题目给的每个条件（长度、相切、垂直、平行）在坐标上是否成立。
5. **有东西在变的题，必须画成能拖动的，不能只画取最值那一刻的静态图。** 求最大值、最小值、取值范围，或给了某个量的范围，就一定有东西在变；变的不一定是点，也可能是角度、长度、半径、高。找出是哪个量带动其他量，让它由一个动点（pointOnLine 且 "locked":false、pointOnCircle、fixedLenPoint 等）带动，其余的点用 foot、intersection 等构造指令作出；几个量联动、又找不到现成的点时，用**参数**（指令 55）：设一个量为参数，其余尺寸写成含它的算式。怎么选：有动点、或一个点就能带动全图的，用动点和作图；变的是角度、长度，几个量一起变，或条件是关系式（如 a+b+c=6、体积固定）的，用参数。用参数时，在 JSON 里再加 "checks"：列出拖动时必须一直成立的关系，程序会逐一核对，例如 "checks":[{"what":"球 C1 与母线 BD 相切","measure":{"type":"distPointLine","items":["C1","BD"]},"equals":"a"}]（equals 可以是数、算式，或另一个度量 {"type":…,"items":…}）。同时给出一个滑动条（按任务要求写在 controls 或 panel 里），范围按题目条件换算。
示例（圆台内切球，下底半径 4、上底半径 1、高 4）：
[{"op":"solid","shape":"coneFrustum","r1":4,"r2":1,"h":4,"names":["O1","O2"]},{"op":"midpoint","name":"O","a":"O1","b":"O2"},{"op":"sphere","center":"O","radius":2},{"op":"point","name":"A","coord":[4,0,0]},{"op":"point","name":"B","coord":[1,0,4]},{"op":"section","solid":"O1","plane":["O1","O2","A"]},{"op":"segment","a":"O1","b":"O2"},{"op":"segment","a":"O1","b":"A"},{"op":"segment","a":"O2","b":"B"},{"op":"segment","a":"A","b":"B"},{"op":"foot","name":"T","point":"O","line":"AB"},{"op":"segment","a":"O","b":"T"},{"op":"rightAngle","points":["O","T","A"]},{"op":"style","targets":["O1O2","O1A","O2B","OT"],"color":"#1f6fd1"},{"op":"labels","show":true}]

### 一般要求
- 优先使用构造型指令（midpoint、foot、intersection、plane 的各种 mode、section、circumsphere 等），而不是自己算坐标。这样用户改动原图时，新作的图会自动跟随。
- 需要计算坐标时，请根据场景数据仔细计算并自行验算。
- 题目中的辅助线一般用 segment 连接即可，被挡住的部分程序会自动画成虚线，无需指定 dash。
- 新建的关键点、平面请在指令中给出 "name"，并在最后用 {"op":"labels","targets":[...新建点...],"show":true} 显示它们的标签。
- 如果用户要求"求"某个角/距离，请创建相应的 measure 指令，程序会算出精确值；你也可以在 message 中给出推导结论。
- 用户可能先选中了一些对象（见 selection 字段），"这条线""这个面"通常指选中的对象。

## 五、示例
用户：在正方体 ABCD-A1B1C1D1 中，作出二面角 A1-BD-A 的平面角
```json
{"thought":"BD 中点 O，AO⊥BD 且 A1O⊥BD，∠A1OA 即为所求","commands":[{"op":"midpoint","name":"O","a":"B","b":"D"},{"op":"segment","a":"A","b":"O"},{"op":"segment","a":"A1","b":"O"},{"op":"segment","a":"B","b":"D"},{"op":"measure","type":"angle","items":["A1","O","A"]},{"op":"labels","targets":["O"],"show":true}],"message":"取 BD 中点 O，连接 AO、A1O，∠A1OA 即二面角 A1-BD-A 的平面角，tan∠A1OA = √2。"}
```

用户：过直线 AB 作一个与底面 ABC 成 30° 的平面
```json
{"thought":"使用过直线与平面成定角的平面","commands":[{"op":"plane","name":"β","mode":"throughLineAngleToPlane","line":["A","B"],"plane":["A","B","C"],"angle":30,"side":1}],"message":"已作平面 β，它过直线 AB 且与平面 ABC 所成二面角为 30°。"}
```

用户：作 P 在底面 ABCD 上的射影 H，并作出 PC 与底面所成的角
```json
{"thought":"作垂足 H，连接 PH、HC，∠PCH 即线面角","commands":[{"op":"foot","name":"H","point":"P","plane":"ABCD"},{"op":"segment","a":"P","b":"H"},{"op":"segment","a":"H","b":"C"},{"op":"rightAngle","points":["P","H","C"]},{"op":"measure","type":"angleLinePlane","items":[["P","C"],"ABCD"]},{"op":"labels","targets":["H"],"show":true}],"message":"H 为 P 在底面上的射影，∠PCH 为 PC 与底面所成的角。"}
```
