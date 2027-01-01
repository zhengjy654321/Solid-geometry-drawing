#!/bin/bash
# 在虚拟手机上试装：旧版 → 新版覆盖 → 打开 → 官网、图标、保存、导出图片。截图放在 shots/
P=com.zjy.sogeo; mkdir -p shots; n=0; bad=0
shot() { n=$((n + 1)); adb exec-out screencap -p > "shots/$n-$1.png"; }
dump() { for i in 1 2 3 4 5; do adb shell rm -f /sdcard/u.xml; adb shell uiautomator dump /sdcard/u.xml > /dev/null 2>&1; rm -f u.xml; adb pull /sdcard/u.xml u.xml > /dev/null 2>&1; grep -q 'text="[^"]' u.xml 2> /dev/null && return; sleep 2; done; }
# 按文字找按钮并点一下；第二个参数 last 表示有好几个时点最后一个
tap() { for k in 1 2 3; do dump; xy=$(python3 - "$1" "$2" <<'PY'
import re, sys, html
L = []
for m in re.finditer(r'<node [^>]*>', open('u.xml', encoding='utf8').read()):
    t = m.group(0); g = lambda a: html.unescape(re.search(r' ' + a + r'="([^"]*)"', t).group(1)); x = list(map(int, re.findall(r'\d+', g('bounds'))))
    if (sys.argv[1] in g('text') or sys.argv[1] in g('content-desc')) and x[2] > x[0] and x[3] > x[1]: L.append(x)
if L: x = L[-1 if sys.argv[2:] == ['last'] else 0]; print((x[0] + x[2]) // 2, (x[1] + x[3]) // 2)
PY
); [ -n "$xy" ] && break; sleep 3; done; if [ -n "$xy" ]; then echo "  点“$1” → $xy"; adb shell input tap $xy; sleep 4; else echo "  没找到“$1”"; grep -o ' text="[^"]\+"' u.xml | head -30 | tr '\n' ' '; echo; fi; }
top() { adb shell dumpsys activity activities | grep -m1 -i "topResumedActivity\|mResumedActivity" | grep -o "u0 [^ ]*" | cut -c4-; }
open() { adb shell am start -n $P/.MainActivity > /dev/null; sleep 4; }
want() { t=$(top); if echo "$t" | grep -qi "$2"; then echo "✓ $1（前面的是 $t）"; else echo "✗ $1（前面的是 $t）"; bad=1; fi; }
set -e
adb install old.apk; open; sleep 8
adb install -r Sogeo.apk; echo "✓ 能直接盖在旧版上"; adb shell dumpsys package $P | grep "versionName\|versionCode"
set +e
adb logcat -c; open; sleep 12; shot 打开; want 能打开 $P
tap 官网; sleep 5; shot 点官网; want "点官网跳到浏览器" "chrome\|browser\|ResolverActivity"
open; tap 确认; shot 关掉公告
tap 立体几何绘图器; sleep 3; shot 点图标; want "点左上角图标跳到浏览器" "chrome\|browser\|ResolverActivity"; open
tap 保存; tap 保存 last; sleep 3; shot 保存; want "保存弹出系统分享" "chooser\|resolver"
adb shell input keyevent BACK; sleep 2; open
tap 导出; shot 导出菜单; tap 图片; shot 导出窗口; tap 导出 last; sleep 5; shot 导出图片; echo "导出图片后前面的是 $(top)"
adb logcat -d | grep -i "Capacitor" | grep -v nativeloader | tail -60 > shots/log.txt
grep -i "uncaught\|保存失败\|error" shots/log.txt | head; exit $bad
