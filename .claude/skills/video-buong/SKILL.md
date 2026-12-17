---
name: video-buong
description: Làm video Facebook theo mẫu "BUÔNG" (trang Hang Pham) — khung 3:4, kể lại bài giảng của Sư Phụ thành nhiều cảnh chữ động trên nền mực đen và màu nghệ. Mở đầu bằng cú móc 3 giây lấy câu đắt nhất, sau đó là các cảnh từ khóa, ký ức, bộ đếm, chuỗi hậu quả, danh sách, so sánh hai bên và cảnh kết "XẢ. THA THỨ."; có phụ đề tô từ khóa, chuyển cảnh quét màu nghệ, kèm ảnh bìa và bài đăng Facebook. Dùng khi người dùng gõ /video-buong, nhắc "phong cách Buông", "kiểu video phớt lờ/tha thứ", "như video lần trước (nền đen vàng nghệ)", hoặc gửi video Sư Phụ giảng đạo lý và muốn kiểu sáng tạo nhiều cảnh.
---

# Video "BUÔNG"

Đọc và làm đúng theo `video-templates/buong/HUONG-DAN.md` (ở gốc repo).
- Thiết kế: `frame.html`, không sửa cho từng video.
- Nội dung: `config.js`, chép từ `config.example.js`.
- Dựng bằng `build.py` (nền, ghép, kiểm tra) và `frames.cjs` (lớp chữ). Ảnh duyệt bằng `preview.cjs`, phụ đề bằng `srt.cjs`.
- Mẫu đúng trông như `examples/khung_mau.jpg` và `examples/video_moi_2-5s.jpg`.

Tóm tắt bắt buộc:
1. Tải video từ link Drive người dùng gửi. Nếu file đang riêng tư, nhờ người dùng mở chia sẻ. Chép lời bằng Whisper `--model medium --language vi --word_timestamps True`.
2. Lên bảng cảnh từ lời Sư Phụ:
   - Cú móc là câu đắt nhất, đưa lên đầu.
   - Chọn kiểu cảnh hợp từng đoạn.
   - Cắt bỏ khoảng lặng dài.
   - Gợi ý 8 tựa đề gây sốc rút từ lời nói.
   - Gửi người dùng duyệt.
3. Viết `config.js` dạng JSON chuẩn. Mọi giây là giây trong video gốc. Chạy `build.py plan` rồi `base`, sau đó `preview.cjs`. Tự xem ảnh duyệt trước khi gửi người dùng.
4. Chạy `frames.cjs`, rồi `build.py final`. Chỉ gửi video khi script in `KIỂM TRA: ĐẠT`, và đã tự xem ảnh chụp mỗi 2,5 giây.
5. Gửi video, `.srt`, ảnh bìa, bài đăng Facebook, cùng danh sách chỗ Whisper nghe chưa rõ để người dùng sửa. Nhắc người dùng tải về vì container là tạm thời.

Nội dung: trình bày đúng lời Sư Phụ nói; không tự bịa tin tức, con số hay trích dẫn.
