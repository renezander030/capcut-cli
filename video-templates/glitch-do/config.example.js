// Mẫu nội dung cho Clip 442 — copy thành config.js trong thư mục làm việc rồi sửa.
window.CFG={
  pill:'Clip 442 || 28/11/2026',          // hỏi người dùng số clip + ngày
  tag:'SƯ PHỤ TIÊN TRI',                  // nhãn nhỏ trên tựa đề (ghi rõ là lời Sư Phụ)
  title1:'TỔNG BÍ THƯ CUỐI CÙNG',         // dòng to (Anton ~20 ký tự là vừa 1 dòng)
  title2:'CỦA TRUNG CỘNG?!',              // dòng hộp đỏ nghiêng
  bar:'TẬP CẬN BÌNH – TỔNG BÍ THƯ CUỐI CÙNG', // thanh đỏ dưới cùng: KHÔNG ghi "Sư Phụ:"
  // Thẻ: [giây xuất hiện, emoji, nhãn ngắn 1 dòng (≤ 18 ký tự)] — tối đa 4 thẻ
  cards:[[2.0,'👑','Bí thư cuối cùng'],[7.0,'🚩','Cờ đỏ sẽ thay đổi'],[11.6,'🗳️','Sẽ có tổng thống'],[37.6,'🧠','Một cái đầu khác']],
  // Phụ đề: [bắt đầu, kết thúc, thẻ đang sáng (1-4, 0 = không), câu]
  segments:[
    [0.0,4.6,1,'Tập Cận Bình là tổng bí thư cuối cùng của Trung Cộng đó nghe con'],
    [5.2,8.2,2,'Và cái cờ, một cờ đỏ, một cái sao bự'],
    [8.2,11.3,2,'với mấy cái sao nhỏ đó sẽ thay đổi'],
    [11.3,13.8,3,'Trung Cộng sau này sẽ là tổng thống đó'],
    [13.8,17.3,3,'Người kế tiếp thay thế Tập Cận Bình là tổng thống'],
    [17.3,20.3,0,'Hồi sáng với dì mấy người nói xong rồi biết'],
    [20.3,23.3,1,'Giống như Tô Lâm là tổng bí thư cuối cùng vậy đó'],
    [23.3,28.3,1,'Cho nên Tập Cận Bình sẽ là tổng bí thư cuối cùng của Trung Cộng'],
    [28.3,32.6,3,'Thì khi sau này họ là tổng thống'],
    [32.6,37.3,3,'thì cũng giống như tổng thống Đài Loan, bà Thái Anh Văn hay là tổng thống Pháp'],
    [37.3,42.3,4,'Vậy đó, thì người ta sẽ có một cái đầu khác'],
    [42.3,46.8,4,'Và một cái tư thế khác để làm cho có nhân tính lại'],
    [46.8,51.4,4,'Còn đảng Cộng sản Trung Cộng nó đâu có nhân tính, nó đâu có cần nhân tính']],
  duration:51.37,                          // độ dài video (giây) — lấy bằng ffprobe
  // Vị trí ảnh nền tầng dưới (ảnh người được nhắc tới): chỉnh để mặt người nằm bên TRÁI, y≈1000
  bg:{left:-260,top:-124,width:1340}
};
