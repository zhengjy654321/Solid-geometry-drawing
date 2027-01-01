#!/bin/bash
# 在虚拟手机上试装：旧版 → 新版覆盖 → 打开 → 点开公告、官网、保存。截图放在 shots/
P=com.zjy.sogeo; mkdir -p shots; n=0
shot() { n=$((n + 1)); adb exec-out screencap -p > "shots/$n-$1.png"; adb shell uiautomator dump /sdcard/u.xml > /dev/null 2>&1; adb pull -q /sdcard/u.xml "shots/$n-$1.xml" > /dev/null 2>&1 || true; }
# 按文字找到按钮并点一下
tap() { adb shell uiautomator dump /sdcard/u.xml > /dev/null 2>&1; adb pull -q /sdcard/u.xml u.xml > /dev/null 2>&1; xy=$(python3 - "$1" <<'PY'
import re, sys
s = open('u.xml', encoding='utf8').read()
for m in re.finditer(r'<node [^>]*>', s):
    t = m.group(0); k = re.search(r' text="([^"]*)"', t).group(1) + '|' + re.search(r'content-desc="([^"]*)"', t).group(1); b = re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', t)
    if sys.argv[1] in k and b:
        x = list(map(int, b.groups())); 
        if x[2] > x[0] and x[3] > x[1]: print((x[0] + x[2]) // 2, (x[1] + x[3]) // 2); break
PY
); if [ -n "$xy" ]; then echo "点“$1” → $xy"; adb shell input tap $xy; sleep 3; else echo "没找到“$1”"; fi; }
top() { adb shell dumpsys activity activities | grep -m1 -i "topResumedActivity\|mResumedActivity"; }
set -e
adb install old.apk; adb shell monkey -p $P -c android.intent.category.LAUNCHER 1 > /dev/null; sleep 12; shot 旧版
adb install -r Sogeo.apk; echo "✓ 能直接盖在旧版上"
adb shell dumpsys package $P | grep "versionName\|versionCode"
set +e
adb logcat -c; adb shell monkey -p $P -c android.intent.category.LAUNCHER 1 > /dev/null; sleep 15; shot 新版打开; top | grep -q $P || { echo "✗ 新版没有打开"; exit 1; }
tap 官网; sleep 4; shot 点官网; echo "点官网后在前面的是：$(top)"
adb shell monkey -p $P -c android.intent.category.LAUNCHER 1 > /dev/null; sleep 3
tap 确认; shot 关掉公告
tap 保存; sleep 2; shot 点保存; tap 保存; tap 确定; sleep 4; shot 分享菜单; echo "保存后在前面的是：$(top)"
adb logcat -d | grep -i "capacitor\|chromium" | tail -40 > shots/log.txt
grep -i "uncaught\|保存失败" shots/log.txt; exit 0
