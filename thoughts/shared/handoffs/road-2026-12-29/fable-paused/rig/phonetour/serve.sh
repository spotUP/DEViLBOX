#!/bin/bash
pkill -f "vite --config /tmp/claude-0/s/446122975109/scratchpad/phonetour/vite.cfg.mts"; sleep 1
cd /home/user/DEViLBOX/.claude/worktrees/agent-aad00d3ca54682d69 && (DEVILBOX_NO_RELOAD=1 setsid nohup node node_modules/.bin/vite --config /tmp/claude-0/s/446122975109/scratchpad/phonetour/vite.cfg.mts > /tmp/claude-0/s/446122975109/scratchpad/phonetour/vite.log 2>&1 < /dev/null &)
sleep 7
