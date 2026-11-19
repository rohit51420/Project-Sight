import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
 plugins:[react()],
 server:{
  fs:{deny:['.env','.env.*','*.{crt,pem}','**/.git/**','**/.data/**','**/.npm-cache/**','**/server/**','**/database/**']},
  watch:{ignored:['**/.data/**','**/.npm-cache/**']},
  proxy:{'/api':'http://127.0.0.1:4000'}
 }
});
