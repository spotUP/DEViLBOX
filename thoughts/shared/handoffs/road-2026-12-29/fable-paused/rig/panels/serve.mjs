import { createServer } from '/home/user/DEViLBOX/node_modules/vite/dist/node/index.js';
process.chdir('/home/user/DEViLBOX/.claude/worktrees/agent-a7b2057e8a5de4b92');
const s = await createServer({ root:'/home/user/DEViLBOX/.claude/worktrees/agent-a7b2057e8a5de4b92', configFile:'/home/user/DEViLBOX/.claude/worktrees/agent-a7b2057e8a5de4b92/vite.config.ts', cacheDir:'/tmp/claude-0/s/446122975109/scratchpad/panels/vite', server:{ host:'127.0.0.1', port:5231, hmr:false, fs:{strict:false} } });
await s.listen(); console.log('up', process.pid);
