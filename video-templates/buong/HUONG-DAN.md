# Mẫu video "BUÔNG"

Đây là kiểu video kể lại bài giảng của Sư Phụ thành nhiều cảnh chữ động: nền mực đen, màu nghệ (lấy từ màu bồ đoàn), chữ Be Vietnam Pro đậm, câu trích chữ nghiêng Playfair Display. Người dùng đã duyệt bản đầu tiên (bài "phớt lờ và tha thứ", 12/2026). Xem `examples/khung_mau.jpg` (6 khung thiết kế) và `examples/video_moi_2-5s.jpg` (video thật, cứ 2,5 giây chụp một khung).

Đọc hết file này trước khi làm video mới.

## Nguyên tắc nội dung
- **Chỉ dùng lời Sư Phụ nói.** Không bịa tin tức, con số, trích dẫn hay chi tiết. Chữ trên khung là lời nói được rút gọn, không thêm ý.
- **Chỗ Whisper nghe không rõ:** đoán hợp lý trong phụ đề rồi **liệt kê cho người dùng kiểm tra**. Câu hoàn toàn không hiểu được thì bỏ trống, không có phụ đề.
- **Cú móc 3 giây đầu:** chọn câu đắt nhất trong bài (thường nằm giữa bài), đưa lên đầu làm đoạn hook. Sau đó video chạy theo đúng trình tự giảng.
- **Tựa đề gây sốc** phải rút từ chính lời trong video. Gợi ý cho người dùng 8 tựa.

## Bố cục 1080×1440 (3:4)
- Chữ nằm trong vùng x 110–970. Phụ đề cách đáy 96px.
- Trên cùng bên trái là **nhãn** (vạch ngang + chữ hoa màu nghệ cách rộng). Góc phải có thể ghi tên chủ đề.
- **Phụ đề** chữ trắng đậm, bóng đen, từ khóa bọc trong `<b>` sẽ có màu vàng.
- **Chuyển cảnh:** mảng màu nghệ quét dọc màn hình trong 0,44 giây, tự có ở đầu mỗi cảnh (trừ cảnh đầu tiên).

## 8 kiểu cảnh (`type`) và cách xử lý hình nền (`look`)
| type | dùng khi | look nên dùng | nội dung |
|---|---|---|---|
| `hook` | cú móc mở đầu | `zoom` (toàn khung, zoom chậm) | `lines` 2 dòng chữ to, `italic` câu hỏi, `ghost` số/chữ viền khổng lồ phía sau, `pulse` giây lóe sáng dòng cuối |
| `keyword` | một từ khóa chính của bài | `band760` (video ở dải trên) | `word`, tối đa 2–3 `chips` (bị gạch ngang khi nói tới, qua `strike`), `quote` câu trích (`<em>` tô vàng), `glow` giây lóe sáng chữ `<em>` |
| `memory` | kể chuyện cũ, ký ức | `memory` (toàn khung màu nâu cũ) | `intro`, `when`, `big`, `italic`, `stamp` (con dấu đỏ), `note` |
| `counter` | có con số lớn trong lời nói | `band700-gray` | `value`, `count.at`, `before`, `label`, `italic`, `shards` (mảnh ảnh vỡ bay vào, tối đa 4) |
| `chain` | chuỗi nguyên nhân → hậu quả | `dim` (toàn khung tối, mờ) | `title` 2 dòng, tối đa 5 `nodes` (emoji, text, small, `bad: true` cho nút cuối màu đỏ) |
| `checklist` | "đáng lẽ thế này… nhưng" | `band700-warm` | `intro` (tùy chọn), `title`, tối đa 3 `rows` ✓, `dim` giây danh sách tối đi, `stamp`, `final` |
| `split` | so sánh hai kiểu người | `split` (trái ấm, phải trắng đen) | `left`/`right`: `head`, `title`, `items` (`p`, `bubble`, `verdict`, `pill`). `switch` là giây chuyển sáng sang bên phải |
| `end` | kết, kêu gọi bình luận | `circle` (nền mực, chân dung tròn) | `why`, `w1`, `w2` (2 chữ đập vào), `line`, `cta` |

Ngoài ra có thêm 2 look: `full` (toàn khung để nguyên) và `band700` (dải trên, giữ màu gốc).

Không phải bài nào cũng đủ 8 cảnh. Chọn kiểu cảnh hợp với từng đoạn lời, có thể dùng một kiểu nhiều lần. Mỗi cảnh nên dài 10–30 giây.

## Quy trình
`T=video-templates/buong` (tính từ gốc repo). `W` là thư mục làm việc trong scratchpad.

1. **Tải video.** Google Drive: `https://drive.usercontent.google.com/download?id=<ID>&export=download&confirm=t`. Nếu tải về ra trang đăng nhập (file HTML), nhờ người dùng mở chia sẻ "Bất kỳ ai có đường liên kết". Kết nối Drive không tải được file lớn hơn 10 MB. Lưu thành `$W/src.mov`.
2. **Chép lời và lấy giây của từng chữ:**
   ```
   ffmpeg -i $W/src.mov -ac 1 -ar 16000 $W/a.wav
   whisper $W/a.wav --model medium --language vi --word_timestamps True --output_format json --output_dir $W/tr
   python3 $T/words.py $W/tr/a.json
   ```
   Tìm khoảng lặng dài để cắt bớt: `ffmpeg -i $W/a.wav -af silencedetect=n=-30dB:d=0.8 -f null -`.
3. **Duyệt ý tưởng trước:** gửi người dùng bảng cảnh (cảnh nào, chữ gì, nói ở giây nào) và 8 tựa đề gợi ý.
4. **Viết `$W/config.js`** từ `config.example.js`. Phần trong `{ }` phải là **JSON chuẩn** (nháy kép, không chú thích).
   - `segments`: các đoạn lấy từ video gốc, theo thứ tự phát. Đoạn hook có `"hook": true` và đứng đầu. Bỏ khoảng lặng bằng cách cắt đoạn ra. Mỗi đoạn có một `look`.
   - `scenes`: mỗi cảnh có `from` (giây gốc bắt đầu cảnh, phải trùng `from` của một đoạn). Mọi `in`/`out`/`at` đều là **giây trong video gốc**, lấy từ `words.py`. Cảnh hook có `"hook": true`.
   - `subs`: `[giây_đầu, giây_cuối, "câu", (true nếu thuộc hook)]`.
   - `camera.cx`: vị trí người nói theo chiều ngang (0 = trái, 1 = phải; 0,47 là hơi lệch trái giữa). `camera.face`: `[x, y, cạnh]` vùng mặt trên khung 1920×1080 cho chân dung tròn ở cảnh kết.
   - Nếu có cảnh `counter`, lấy một khung làm ảnh mảnh vỡ: `ffmpeg -ss <giây> -i $W/src.mov -frames:v 1 $W/still.jpg`.
5. **Dựng nền:** `python3 $T/build.py plan $W` (xem giờ ra của từng cảnh, không được có dòng `!!`), rồi `python3 $T/build.py base $W` (khoảng 2 phút).
6. **Ảnh duyệt:** `NODE_PATH=$(npm root -g) node $T/preview.cjs $W <giây ra> ...` (5–15 mốc, mỗi cảnh 1–2 mốc). **Tự xem `preview/sheet.jpg` trước**: chữ không tràn, dấu tiếng Việt không bị cắt, không che mặt người nói. Sau đó gửi người dùng duyệt.
7. **Xem trước 10 giây (nếu người dùng muốn):** tạm đặt `segments`/`scenes`/`subs` chỉ phủ khoảng 10 giây đầu, chạy bước 5, 8, 9.
8. **Xuất lớp chữ:** `NODE_PATH=$(npm root -g) node $T/frames.cjs $W 4`. Mất khoảng 10 phút cho 2,5 phút video. Lệnh chạy lâu thì cho chạy nền. Cuối cùng phải in "ĐỦ".
9. **Ghép và kiểm tra:** `python3 $T/build.py final $W $W/out.mp4`. Lệnh tự in `KIỂM TRA: ĐẠT` hoặc `CHƯA ĐẠT`. **Chỉ gửi video khi ĐẠT.** Ngoài ra chụp khung mỗi 2,5 giây để tự xem lại:
   ```
   ffmpeg -i $W/out.mp4 -vf "fps=1/2.5,scale=216:288,tile=10x6" -frames:v 1 $W/all.jpg
   ```
10. **Phụ đề, ảnh bìa, bài đăng:**
    ```
    NODE_PATH=$(npm root -g) node $T/srt.cjs $W > $W/out.srt
    ffmpeg -ss 4.5 -i $W/out.mp4 -frames:v 1 -q:v 2 $W/anh-bia.jpg
    ```
    Bài đăng Facebook gồm: ⚠️ + tựa đề in hoa, 1–2 câu mở, "Sư Phụ dạy: …", 3 ý 🔸, đoạn so sánh, 👉 câu kết, 💬 câu hỏi kêu gọi bình luận, hashtag.
11. **Gửi** video, `.srt`, ảnh bìa, bài đăng, danh sách chỗ nghe chưa rõ. Nhắc người dùng tải về vì container là tạm thời.

## Lỗi đã gặp (đừng lặp lại)
- **Nối đoạn bằng concat demuxer (`-f concat -c copy`):** mốc thời gian lệch, màn hình đứng ở màu nghệ nhiều giây, chữ chạy sai cảnh, tiếng trôi dần. `build.py` đã cắt đúng từng khung và nối bằng concat filter.
- **Chuỗi PNG dài (4.000+ ảnh):** ffmpeg chỉ đọc được 2.510 ảnh. `frames.cjs` đã chia thành các khúc 600 khung dạng ffv1.
- **`loudnorm`:** ra NaN ở đoạn lặng cuối, làm hỏng bước mã hóa AAC. `build.py` đo bằng `ebur128` rồi chỉnh volume.
- **Dấu tiếng Việt bị cắt** (Ô, Ậ, Ă, chân chữ g) khi dùng `overflow:hidden` để làm hiệu ứng chữ trồi lên: phải chừa `padding-top`. Hiệu ứng chạy chữ dùng `clip-path` có lề âm.
- **Chụp lớp chữ phải dùng `omitBackground: true`**, nếu không nền sẽ trắng.
- **Giây ở ranh giới hai đoạn** luôn thuộc đoạn sau.

## Công cụ cần có
ffmpeg, whisper (`pip install openai-whisper`), Node + Playwright (có sẵn trong máy cloud), Python 3. Font nằm sẵn trong `fonts/` (Be Vietnam Pro, Playfair Display — giấy phép OFL), không cần mạng.
