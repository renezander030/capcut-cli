// Mẫu BUÔNG — xuất phụ đề .srt theo giờ RA (đã tính đoạn cắt):  NODE_PATH=$(npm root -g) node srt.cjs WORK > out.srt
const {chromium}=require('playwright');const fs=require('fs'),path=require('path');
const WORK=path.resolve(process.argv[2]);
for(const f of ['frame.html','fonts.css'])fs.copyFileSync(path.join(__dirname,f),path.join(WORK,f));
(async()=>{const b=await chromium.launch();const pg=await b.newPage();await pg.goto('file://'+WORK+'/frame.html');
 const L=(await pg.evaluate(()=>window.SUBS_OUT)).sort((a,b)=>a[0]-b[0]);await b.close();
 const f=x=>{const ms=Math.max(0,Math.round(x*1000)),h=Math.floor(ms/3600000),m=Math.floor(ms/60000)%60,s=Math.floor(ms/1000)%60;return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')},${String(ms%1000).padStart(3,'0')}`};
 process.stdout.write(L.map((x,i)=>`${i+1}\n${f(x[0])} --> ${f(x[1])}\n${x[2].replace(/<br\s*\/?>/g,' ').replace(/<[^>]+>/g,'')}\n`).join('\n'));})();
