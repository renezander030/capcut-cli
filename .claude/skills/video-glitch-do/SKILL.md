---
name: video-glitch-do
description: Làm video Facebook theo mẫu "Glitch Đỏ" (Clip 442, trang Hang Pham) — khung 3:4, tầng trên là Sư Phụ nói (giữ nguyên hình), tầng dưới là ảnh người được nhắc tới giữ màu thật, tựa đề trắng glitch lệch màu + hộp đỏ, 4 thẻ emoji một cột bên phải bay vào theo lời nói, phụ đề và thanh đỏ dưới cùng, có animation. Dùng khi người dùng muốn video kiểu táo bạo, phá cách, ma mị, tựa đề gây sốc, "glitch đỏ", "kiểu 1", hoặc giống Clip 442.
---

# Video "Glitch Đỏ"

Đọc và làm đúng theo `video-templates/glitch-do/HUONG-DAN.md` (ở gốc repo). Thiết kế nằm ở `frame.html`, nội dung ở `config.js` (mẫu: `config.example.js`). Dựng bằng `preview.cjs` (ảnh duyệt) và `render-overlays.cjs` (lớp chữ động). Khung đúng trông như `examples/khung_mau.jpg`.

Tóm tắt bắt buộc:
1. Tải video và ảnh từ link Drive người dùng gửi. Chép lời bằng Whisper `--model medium --language vi`.
2. Viết `config.js`:
   - Tựa đề gây sốc rút từ lời Sư Phụ, nhãn "SƯ PHỤ TIÊN TRI" hoặc tương tự.
   - Tối đa 4 thẻ emoji, xuất hiện theo giây được nói tới.
   - Phụ đề đã sửa tên riêng.
   - Thanh đỏ dưới cùng **không ghi "Sư Phụ:"**.
   - Hỏi **số clip và ngày** cho nhãn `Clip <số> || <ngày>`. Hỏi lại những chỗ nghe không rõ.
3. Giữ đúng yêu cầu người dùng đã chốt:
   - Không phủ filter lên người nói.
   - Không có cột vàng bên trái.
   - Ít đường gạch: không băng chạy, không sọc nhiễu.
   - Ảnh tầng dưới rõ mặt, nằm bên trái.
4. Gửi ảnh duyệt trước, rồi mới dựng lớp chữ động và ghép video bằng ffmpeg.
5. Gửi video + `.srt` + gợi ý chú thích Facebook. Nhắc người dùng tải về vì container là tạm thời.

Nội dung: trình bày đúng lời Sư Phụ nói; không tự bịa tin tức, con số hay trích dẫn.
