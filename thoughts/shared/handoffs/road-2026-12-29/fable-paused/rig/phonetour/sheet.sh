#!/bin/bash
# sheet.sh out name1 name2 ... : contact sheet of up to 4 shots with labels
T=/tmp/claude-0/s/446122975109/scratchpad/phonetour; out=$1; shift
args=(); for n in "$@"; do args+=("$T/${SH:-shots}/$n.png"); done
montage "${args[@]}" -resize 50% -tile ${TILE:-4x1} -geometry +2+2 -background '#444' -label '%t' -pointsize 14 $T/sheets/$out.jpg 2>&1 | head -3
