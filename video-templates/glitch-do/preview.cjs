// Ảnh duyệt trước: WORK=<thư mục> NODE_PATH=$(npm root -g) node preview.cjs 1 15 40   (các giây muốn chụp)
// Cần speaker.jpg (1 khung từ video, đã crop 1080x720) trong WORK để làm nền tầng trên.
const {chromium}=require('playwright');const W=process.env.WORK||process.cwd();
const ts=process.argv.slice(2).map(Number);
(async()=>{const b=await chromium.launch();const pg=await b.newPage({viewport:{width:1080,height:1440}});
await pg.goto('file://'+W+'/frame.html?preview');await pg.evaluate(()=>document.fonts.ready);await pg.waitForTimeout(400);
for(const t of (ts.length?ts:[1,15])){await pg.evaluate(t=>setT(t),t);await pg.screenshot({path:`${W}/preview_${t}.png`});}
await b.close();})();
