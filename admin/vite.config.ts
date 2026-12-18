import {defineConfig} from 'vite';
const proxy=Object.fromEntries(['/admin/v1','/life-scenes','/auth','/catalog','/me','/config','/styles'].map(path=>[path,{target:'http://127.0.0.1:8000',changeOrigin:false}]));
export default defineConfig({server:{host:'0.0.0.0',allowedHosts:['terminal.local'],proxy},build:{sourcemap:false}});
