// Dựng lớp chữ động (PNG trong suốt, 30 khung/giây) cho mẫu Glitch Đỏ.
// Dùng: WORK=<thư mục có frame.html, config.js, bg.jpg> NODE_PATH=$(npm root -g) node render-overlays.cjs
const {chromium}=require('playwright');const fs=require('fs');const vm=require('vm');
const W=process.env.WORK||process.cwd();
const ctx={window:{}};vm.runInNewContext(fs.readFileSync(W+'/config.js','utf8'),ctx);
const N=Math.ceil(ctx.window.CFG.duration*30);
fs.mkdirSync(W+'/ov',{recursive:true});
(async()=>{const b=await chromium.launch();
const work=async(from,to)=>{const pg=await b.newPage({viewport:{width:1080,height:1440}});
 await pg.goto('file://'+W+'/frame.html');await pg.evaluate(()=>document.fonts.ready);await pg.waitForTimeout(500);
 for(let i=from;i<to;i++){await pg.evaluate(t=>setT(t),i/30);
  await pg.screenshot({path:`${W}/ov/${String(i).padStart(5,'0')}.png`,omitBackground:true});}};
const P=4,step=Math.ceil(N/P);await Promise.all([...Array(P)].map((_,k)=>work(k*step,Math.min(N,(k+1)*step))));
await b.close();console.log('frames',N);})();
