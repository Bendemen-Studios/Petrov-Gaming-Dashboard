const path=require('node:path');
module.exports={apps:[{name:'petrov-claimer',script:'claimer/worker.mjs',cwd:path.resolve(__dirname,'..'),interpreter:'node',node_args:'--env-file-if-exists=.env',instances:1,exec_mode:'fork',autorestart:true,kill_timeout:60000,time:true}]};
