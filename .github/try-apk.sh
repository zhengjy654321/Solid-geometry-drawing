#!/bin/bash
# 在虚拟手机上试装：旧版 → 新版覆盖 → 打开 → 官网、图标、保存、导出图片。截图放在 shots/
P=com.zjy.sogeo; mkdir -p shots; n=0; bad=0
shot() { n=$((n + 1)); adb exec-out screencap -p > "shots/$n-$1.png"; }
dump() { for i in 1 2 3 4 5; do adb shell rm -f /sdcard/u.xml; adb shell uiautomator dump /sdcard/u.xml > /dev/null 2>&1; rm -f u.xml; adb pull /sdcard/u.xml u.xml > /dev/null 2>&1; grep -q 'text="[^"]' u.xml 2> /dev/null && return; sleep 2; done; }
# 按文字找按钮并点一下；第二个参数 last 表示有好几个时点最后一个
tap() { for k in 1 2 3; do dump; xy=$(python3 - "$1" "$2" <<'PY'
import re, sys
import xml.etree.ElementTree as E
L = []; X = [] # X：文字完全一样的，优先
for t in E.parse('u.xml').iter('node'):
    x = list(map(int, re.findall(r'-?\d+', t.get('bounds') or '')))
    if len(x) == 4 and (sys.argv[1] in (t.get('text') or '') or sys.argv[1] in (t.get('content-desc') or '')) and x[2] > x[0] and x[3] > x[1]:
        L.append(x)
        if sys.argv[1] in (t.get('text'), t.get('content-desc')): X.append(x)
L = X or L
if L: x = L[-1 if sys.argv[2:] == ['last'] else 0]; print((x[0] + x[2]) // 2, (x[1] + x[3]) // 2)
PY
); [ -n "$xy" ] && break; sleep 3; done; if [ -n "$xy" ]; then echo "  点“$1” → $xy"; adb shell input tap $xy; sleep 4; else echo "  没找到“$1”"; grep -o ' text="[^"]\+"' u.xml | head -30 | tr '\n' ' '; echo; fi; }
enter() { adb shell input keyevent 66; sleep 4; } # 回车：点窗口里的主要按钮
top() { adb shell dumpsys activity activities | grep -m1 -i "topResumedActivity\|mResumedActivity" | grep -o "u0 [^ ]*" | cut -c4-; }
open() { adb shell am start -n $P/.MainActivity > /dev/null; sleep 4; }
want() { t=$(top); if echo "$t" | grep -qi "$2"; then echo "✓ $1（前面的是 $t）"; else echo "✗ $1（前面的是 $t）"; bad=1; fi; }
set -e
adb install old.apk; open; sleep 8
adb install -r Sogeo.apk; echo "✓ 能直接盖在旧版上"; adb shell dumpsys package $P | grep "versionName\|versionCode"
set +e
adb shell am start -a android.settings.APPLICATION_DETAILS_SETTINGS -d package:$P > /dev/null; sleep 4; shot 图标
adb shell am force-stop $P; adb shell screenrecord --time-limit 20 --size 540x1200 /sdcard/s.mp4 & sleep 1; adb shell am start -n $P/.MainActivity > /dev/null; wait; adb pull /sdcard/s.mp4 shots/start.mp4 > /dev/null 2>&1
adb logcat -c; open; sleep 12; shot 打开; want 能打开 $P
tap 官网; sleep 5; shot 点官网; want "点官网跳到浏览器" "chrome\|browser\|ResolverActivity"
open; tap 确认; shot 关掉公告
tap SOGEO; sleep 3; shot 点图标; want "点左上角图标跳到浏览器" "chrome\|browser\|ResolverActivity"; open
tap 立体; shot 立体菜单; tap 正方体; shot 正方体; enter; shot 画好
share() { want "$1弹出系统分享" "chooser\|resolver"; shot "$1"; adb shell input keyevent BACK; sleep 2; open; }
tap 保存; enter; sleep 3; share 保存
tap "导出 ▾"; shot 导出菜单; tap "导出 PNG 图片"; sleep 4; share 导出图片
tap "导出 ▾"; tap "可交互网页…"; shot 网页窗口; enter; sleep 6; share 导出网页
# 联网通知：铃铛里能看到版本情况（真的去官网读）；再换成自称 2.0.1 的那个，应当提醒更新
if [ -f remind-test.apk ]; then
  have() { dump; if grep -q "$1" u.xml; then echo "✓ $2"; else echo "✗ $2"; bad=1; grep -o ' text="[^"]\+"' u.xml | head -40 | tr '\n' ' '; echo; fi; }
  net() { adb shell 'echo | nc -w 6 sogeomath.github.io 443 > /dev/null 2>&1 && echo 通 || echo 不通' | tr -d '\r'; }
  for i in 1 2 3 4 5 6; do N=$(net); [ "$N" = 通 ] && break; sleep 5; done; echo "  虚拟手机到官网的网络：$N"; adb shell dumpsys package $P | grep -m1 'permission.INTERNET'
  adb logcat -c; adb shell am force-stop $P; open; sleep 9; tap 确认; tap 公告; adb shell input swipe 540 1700 540 500; sleep 2; shot 铃铛; have "已是最新" "从官网读到了最新版本号"
  adb install -r -d remind-test.apk > /dev/null; adb shell am force-stop $P; open; sleep 12; (npm i --no-save --silent ws; timeout 60 node .github/probe.js) 2>&1 | tee shots/probe.txt; shot 更新提醒; have "有新版本" "旧版打开时提醒更新"
  tap "下载安卓版"; sleep 5; shot 点下载; want "点下载跳到浏览器" "chrome\|browser\|ResolverActivity\|documentsui"
fi
adb logcat -d | grep -iE "chromium|cr_|net_error|NetworkSecurity" | tail -60 > shots/net.txt
adb logcat -d | grep -i "Capacitor" | grep -v nativeloader | tail -60 > shots/log.txt
grep -i "uncaught\|保存失败\|error" shots/log.txt | head; exit $bad
