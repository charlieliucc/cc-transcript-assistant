import {build} from 'electron-builder';import path from 'node:path';import {electronPath} from './runtime.mjs';
const exe=electronPath();const electronDist=process.platform==='darwin'?path.resolve(exe,'../../../../'):path.dirname(exe);
await build({dir:true,config:{electronDist,mac:{identity:null}}});
