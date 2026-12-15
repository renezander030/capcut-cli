// Mẫu BUÔNG — xuất lớp chữ động thành các khúc video trong suốt WORK/ov/cNNN.mkv (ffv1, yuva420p).
//   NODE_PATH=$(npm root -g) node frames.cjs WORK [số_tiến_trình=4]
// Cần chạy "python3 build.py base WORK" trước (để có timeline.js).
// Mỗi khúc 600 khung: chụp PNG -> mã hóa ffv1 -> xóa PNG. Không để chuỗi PNG dài: ffmpeg từng đọc thiếu khung.
const {chromium}=require('playwright');
const {spawnSync,spawn}=require('child_process');
const fs=require('fs'),path=require('path');
const HERE=__dirname;
const [,,workArg,a2,a3,a4]=process.argv;
const WORK=path.resolve(workArg||'.');
const CH=600;
function prep(){ // chép file mẫu vào WORK (giữ config.js, timeline.js của WORK)
  for(const f of ['frame.html','fonts.css'])fs.copyFileSync(path.join(HERE,f),path.join(WORK,f));
  fs.cpSync(path.join(HERE,'fonts'),path.join(WORK,'fonts'),{recursive:true});
}
async function worker(chunks){
  const b=await chromium.launch();const pg=await b.newPage({viewport:{width:1080,height:1440}});
  pg.on('pageerror',e=>{console.error('LỖI TRANG',e.message);process.exit(2)});
  await pg.goto('file://'+WORK+'/frame.html');await pg.evaluate(()=>document.fonts.ready);await pg.waitForTimeout(500);
  const total=await pg.evaluate(()=>window.TL.total);
  for(const c of chunks){
    const a=c*CH,e=Math.min(total,a+CH);if(a>=e)continue;
    const tmp=path.join(WORK,'ov','png_'+c);fs.mkdirSync(tmp,{recursive:true});
    for(let i=a;i<e;i++){await pg.evaluate(t=>window.render(t),i/30);
      await pg.screenshot({path:path.join(tmp,String(i-a).padStart(4,'0')+'.png'),omitBackground:true});}
    const r=spawnSync('ffmpeg',['-v','error','-y','-framerate','30','-i',path.join(tmp,'%04d.png'),'-frames:v',String(e-a),'-c:v','ffv1','-pix_fmt','yuva420p',path.join(WORK,'ov','c'+String(c).padStart(3,'0')+'.mkv')]);
    if(r.status!==0){console.error(String(r.stderr));process.exit(3)}
    fs.rmSync(tmp,{recursive:true});console.log('xong khúc',c,a,'-',e);
  }
  await b.close();
}
(async()=>{
  if(a2==='--worker'){await worker(JSON.parse(a3));return;}
  prep();
  const tl=fs.readFileSync(path.join(WORK,'timeline.js'),'utf8');const total=JSON.parse(tl.slice(tl.indexOf('{'),tl.lastIndexOf('}')+1)).total;
  const ov=path.join(WORK,'ov');fs.rmSync(ov,{recursive:true,force:true});fs.mkdirSync(ov);
  const N=+(a2||4),nc=Math.ceil(total/CH);const lists=[...Array(N)].map(()=>[]);for(let c=0;c<nc;c++)lists[c%N].push(c);
  const ps=lists.filter(l=>l.length).map(l=>new Promise((res,rej)=>{const p=spawn(process.execPath,[__filename,WORK,'--worker',JSON.stringify(l)],{stdio:'inherit',env:process.env});p.on('exit',c=>c?rej(new Error('worker '+c)):res())}));
  await Promise.all(ps);
  // kiểm tra tổng khung
  let sum=0;for(const f of fs.readdirSync(ov).filter(f=>f.endsWith('.mkv')).sort()){const r=spawnSync('ffprobe',['-v','error','-count_frames','-select_streams','v','-show_entries','stream=nb_read_frames','-of','csv=p=0',path.join(ov,f)]);sum+=parseInt(String(r.stdout))}
  console.log(`Lớp chữ: ${sum} khung (cần ${total})`+(sum===total?' — ĐỦ':' — THIẾU, chạy lại'));
  if(sum!==total)process.exit(1);
})();
