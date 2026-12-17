# Mẫu video "Glitch Đỏ" (Clip 442)

Kiểu khung táo bạo, giật nhiễu, đỏ đen, dành cho chủ đề nóng, thời sự, lời tiên tri của Sư Phụ. Người dùng đã duyệt bản Clip 442 (xem `examples/khung_mau.jpg`). Đọc hết file này trước khi làm clip mới.

## Bố cục (1080×1440, 3:4)
- **Tầng trên (0–720):** video Sư Phụ nói, **giữ nguyên hình gốc**: không phủ filter, không làm nhiễu, không tô màu lên người nói.
- **Nhãn Clip** pill đỏ viền trắng, `Clip <số> || <ngày>` (hỏi người dùng).
- **Không có cột vàng bên trái.**
- **Tựa đề** nằm ở ranh giới hai tầng:
  - Nhãn nhỏ đen viền đỏ "⚠ SƯ PHỤ TIÊN TRI" (luôn ghi rõ đây là lời Sư Phụ, không viết như tin đã xảy ra).
  - Dòng to chữ trắng Anton, bóng lệch màu đỏ/xanh kiểu glitch.
  - Dòng hộp đỏ nghiêng.
- **Tầng dưới (720–1440):** ảnh người/sự kiện được nhắc tới (`bg.jpg`), **giữ màu thật, nhìn rõ mặt**. Mặt người nằm bên **trái**, khoảng y≈1000. Chỉ làm tối nhẹ ở mép trên (cho tựa đề) và bên phải (cho thẻ).
- **Thẻ:** tối đa 4, xếp **một cột bên phải** (x 575–970). Mỗi thẻ gồm emoji và nhãn ngắn 1 dòng. Thẻ đang nói thì nền đỏ sáng, các thẻ khác mờ.
- **Phụ đề** chữ trắng viền đen ở y≈1212.
- **Thanh đỏ dưới cùng** (y 1306–1372): chỉ ghi nội dung chính, ví dụ "TẬP CẬN BÌNH – TỔNG BÍ THƯ CUỐI CÙNG". **Không ghi "Sư Phụ:" ở đây.**
- **Ít đường gạch cho đỡ rối mắt:** không băng chữ chạy ngang, không sọc nhiễu, thẻ không viền khung.

## Animation (đã có sẵn trong frame.html)
- Nhãn Clip rơi xuống, tựa đề đập vào làm rung khung, dòng hộp đỏ hiện ra kiểu giật nhiễu, chữ thỉnh thoảng lệch màu.
- Ảnh nền zoom chậm, thỉnh thoảng có vệt nhiễu (chỉ trên ảnh nền, không trên người nói).
- Mỗi thẻ bay vào đúng giây được nhắc tới. Phụ đề nảy lên khi đổi câu. Thanh đỏ trượt ra ở giây 2,3.

## Quy trình
1. **Tải video:** Google Drive `https://drive.usercontent.google.com/download?id=<ID>&export=download&confirm=t`.
2. **Chép lời:** `whisper src.mov --model medium --language vi`. Sửa tên riêng nghe sai (ví dụ "Tập trưởng Bình" → Tập Cận Bình) và **hỏi lại người dùng** chỗ không chắc.
3. **Chuẩn bị thư mục làm việc WORK** gồm:
   - `frame.html` (copy từ đây)
   - `config.js` (copy từ `config.example.js` rồi sửa: pill, tag, title1, title2, bar, cards, segments, duration)
   - `bg.jpg` (ảnh tầng dưới, thường người dùng để trong cùng thư mục Drive)
   - `speaker.jpg` (một khung của video: `ffmpeg -ss 20 -i src.mov -frames:v 1 -vf "crop=1440:960:200:100,scale=1080:720" speaker.jpg`)
4. **Chỉnh ảnh nền:** sửa `bg.left/top/width` trong config để mặt người nằm bên trái và không bị thẻ hay phụ đề che. Ảnh phải phủ kín ngang 1080, không để hở mép phải.
5. **Duyệt trước:** `WORK=$W NODE_PATH=$(npm root -g) node preview.cjs 1 15 40`. Gửi ảnh cho người dùng duyệt trước khi dựng.
6. **Dựng lớp chữ động:** `WORK=$W NODE_PATH=$(npm root -g) node render-overlays.cjs`. Lệnh tạo `ov/00000.png`… với 30 khung/giây, mất khoảng 1,5 phút cho 50 giây video.
7. **Ghép video** (video gốc quay ngang 1920×1080):
   ```
   ffmpeg -i src.mov -framerate 30 -i $W/ov/%05d.png -filter_complex "[0:v]crop=1440:960:200:100,scale=1080:720,pad=1080:1440:0:0:black,setsar=1,fps=30[b];[b][1:v]overlay=0:0:eof_action=repeat,format=yuv420p[v]" -map "[v]" -map 0:a -c:v libx264 -crf 20 -c:a aac -movflags +faststart -shortest out.mp4
   ```
   Chỉnh `crop` nếu người nói đứng lệch. Đầu người nói phải nằm dưới pill và trên tựa đề.
8. **Gửi kết quả:** video, file `.srt` (tạo từ `segments`) và gợi ý chú thích Facebook (⚠️ + ý chính + 🙏). Nhắc người dùng tải về.

## Lưu ý
- Script dùng đuôi `.cjs` vì repo có `"type": "module"`.
- Vùng an toàn: chữ nằm trong x 110–970, y 68–1372 (bảng tin 4:5 và Reels 9:16 cắt mép).
- Không tự bịa tin tức, con số hay trích dẫn. Tựa đề có thể gây sốc nhưng phải là lời Sư Phụ nói.
- Không lưu ảnh báo chí hay video gốc vào repo.
