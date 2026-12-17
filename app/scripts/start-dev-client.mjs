// Starts Metro for the development client (RITMO_APP_VARIANT=development). Extra arguments go to `expo start`.
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {devClientEnv} from './dev-client-env.mjs';

const eas=JSON.parse(fs.readFileSync(new URL('../eas.json',import.meta.url),'utf8'));
const cli=createRequire(import.meta.url).resolve('expo/bin/cli');
const child=spawn(process.execPath,[cli,'start','--dev-client',...process.argv.slice(2)],{stdio:'inherit',env:devClientEnv(eas,process.env)});
child.on('exit',(code,signal)=>process.exit(signal?1:code??1));
