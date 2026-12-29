#!/bin/bash
# restart my vite (no watcher: restart after edits)
D=/tmp/claude-0/s/446122975109/scratchpad/phone
[ -f $D/vite.pid ] && kill $(cat $D/vite.pid) 2>/dev/null; sleep 1
cd /home/user/DEViLBOX/.claude/worktrees/agent-a907f2c0b9f96847c && DEVILBOX_NO_RELOAD=1 setsid nohup node node_modules/.bin/vite --config $D/vite.phone.config.mts > $D/vite.log 2>&1 < /dev/null &
disown
echo $! > $D/vite.pid; sleep 8
