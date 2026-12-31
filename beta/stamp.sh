#!/bin/sh
# 发布前运行：按内容给 index.html 里的 js、css 加版本号，并写入 version.txt。
# 网页打开时会核对 version.txt，发现自己是旧的就自动换成最新版（见 index.html 开头）。
cd "$(dirname "$0")" || exit 1
v=$(cat $(ls js/*/*.js css/*.css fonts/*.woff2 | sort) | sha1sum | cut -c1-10)
body=$(sed -E 's/((src|href)="(js|css)\/[^"?]*)(\?v=[^"]*)?"/\1"/g; s/SG_VER = .[^;]*;/SG_VER = "";/' index.html | sha1sum | cut -c1-6)
v="$v$body"
sed -i -E "s/((src|href)=\"(js|css)\/[^\"?]*)(\?v=[^\"]*)?\"/\1?v=$v\"/g; s/SG_VER = .[^;]*;/SG_VER = \"$v\";/" index.html
printf '%s' "$v" > version.txt
echo "$v"
