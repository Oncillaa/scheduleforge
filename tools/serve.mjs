import http from 'node:http';
import fs from 'node:fs/promises';

const host='127.0.0.1';
const port=Number(process.env.PORT ?? 8787);
if(!Number.isInteger(port)||port<0||port>65535) throw new Error('PORT must be an integer from 0 to 65535.');
const files=new Map([
  ['/index.html','text/html; charset=utf-8'],
  ['/src/style.css','text/css; charset=utf-8'],
  ['/assets/rainline-hero.jpg','image/jpeg; charset=utf-8'],
  ['/assets/rainline-loop.webp','image/webp; charset=utf-8'],
  ['/src/core.mjs','text/javascript; charset=utf-8'],
  ['/src/app.mjs','text/javascript; charset=utf-8'],
  ['/src/i18n.mjs','text/javascript; charset=utf-8'],
  ['/sw.js','text/javascript; charset=utf-8'],
  ['/manifest.webmanifest','application/manifest+json; charset=utf-8'],
  ['/assets/mark-192.png','image/png'],
  ['/assets/mark-512.png','image/png'],
  ['/assets/mark.svg','image/svg+xml'],
]);
const root = new URL('../',import.meta.url);
const server=http.createServer(async(req,res)=>{
  let pathname;
  try { pathname=new URL(req.url,'http://localhost').pathname; }
  catch { res.writeHead(400).end('Bad request'); return; }
  if(pathname==='/') pathname='/index.html';
  const type=files.get(pathname);
  if(req.method!=='GET'&&req.method!=='HEAD') { res.writeHead(405,{'Allow':'GET, HEAD'}).end(); return; }
  if(!type) { res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'}).end('Not found'); return; }
  try {
    const data=await fs.readFile(new URL(pathname.slice(1),root));
    res.writeHead(200,{'Content-Type':type,'Content-Length':data.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    res.end(req.method==='HEAD'?undefined:data);
  } catch { res.writeHead(404).end('App file unavailable'); }
});
server.listen(port,host,()=>console.log(`ScheduleForge is ready at http://${host}:${server.address().port}/`));
