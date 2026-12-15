// Mẫu BUÔNG — ảnh duyệt: chồng lớp chữ lên khung nền thật ở các giây (giờ RA) cho trước.
//   NODE_PATH=$(npm root -g) node preview.cjs WORK 3 15 40 ...   -> WORK/preview/sheet.jpg (+ từng ảnh)
// Cần "python3 build.py base WORK" trước. Xem giờ ra của từng cảnh bằng "python3 build.py plan WORK".
const {chromium}=require('playwright');const {spawnSync}=require('child_process');
const fs=require('fs'),path=require('path');
const WORK=path.resolve(process.argv[2]);const ts=process.argv.slice(3).map(Number);
for(const f of ['frame.html','fonts.css'])fs.copyFileSync(path.join(__dirname,f),path.join(WORK,f));
fs.cpSync(path.join(__dirname,'fonts'),path.join(WORK,'fonts'),{recursive:true});
const tl=fs.readFileSync(path.join(WORK,'timeline.js'),'utf8');const TL=JSON.parse(tl.slice(tl.indexOf('{'),tl.lastIndexOf('}')+1));
const P=path.join(WORK,'preview');fs.mkdirSync(P,{recursive:true});
(async()=>{const b=await chromium.launch();const pg=await b.newPage({viewport:{width:1080,height:1440}});
 pg.on('pageerror',e=>console.error('LỖI TRANG',e.message));
 await pg.goto('file://'+WORK+'/frame.html');await pg.evaluate(()=>document.fonts.ready);await pg.waitForTimeout(400);
 const outs=[];
 for(const t of ts){await pg.evaluate(t=>window.render(t),t);const ov=path.join(P,`ov_${t}.png`);await pg.screenshot({path:ov,omitBackground:true});
  let k=0;for(let i=0;i<TL.segs.length;i++)if(TL.segs[i][2]<=t)k=i;const local=(t-TL.segs[k][2]).toFixed(3);
  const out=path.join(P,`khung_${String(t).padStart(6,'0')}.jpg`);
  spawnSync('ffmpeg',['-v','error','-y','-ss',local,'-i',path.join(WORK,'base',`p${String(k).padStart(2,'0')}.mkv`),'-i',ov,'-filter_complex','[0:v][1:v]overlay','-frames:v','1','-q:v','3',out]);
  fs.rmSync(ov);outs.push(out);}
 await b.close();
 const cols=Math.min(6,outs.length),rows=Math.ceil(outs.length/cols);
 spawnSync('ffmpeg',['-v','error','-y',...outs.flatMap(o=>['-i',o]),'-filter_complex',outs.map((_,i)=>`[${i}:v]scale=360:480[s${i}]`).join(';')+';'+outs.map((_,i)=>`[s${i}]`).join('')+`xstack=inputs=${outs.length}:layout=${outs.map((_,i)=>`${(i%cols)*360}_${Math.floor(i/cols)*480}`).join('|')}:fill=black`,'-frames:v','1',path.join(P,'sheet.jpg')]);
 console.log('Ảnh duyệt:',path.join(P,'sheet.jpg'));
})();
