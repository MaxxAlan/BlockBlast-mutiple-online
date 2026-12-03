# BlockBlast Multiplayer Online

Dự án hướng dẫn xây dựng game xếp block trên web bằng React, Vite, Node.js và Socket.IO. Toàn bộ mã nguồn dự án được công khai để đọc, học, chạy thử và chỉnh sửa riêng tư. Không cần tài khoản, không thu phí, không cam kết dịch vụ. Đây là dự án độc lập, lấy cảm hứng từ Block Blast! của Hungry Studio.

## Chơi và học

Các chế độ: Solo, Co-op, Versus, PvE và Training. Người chơi được chơi miễn phí trên bản chính thức khi site hoạt động. Không tự phát hành, thương mại hóa hoặc host công khai bản sao nếu chưa được chủ sở hữu cấp phép bằng văn bản.

## Chạy thử trên máy cá nhân

Cần Node.js 22.22.2. Clone repository, từ thư mục gốc:
```sh
npm ci --prefix server
npm ci --prefix client
```
Terminal 1: `npm --prefix server start`.
Terminal 2: `npm --prefix client run dev`.
Mở địa chỉ localhost do Vite hiển thị. Vite proxy API và Socket.IO sang port 3001.

## Đọc mã nguồn theo thứ tự

1. `client/src/utils/gameLogic.js`: lưới 8x8, sinh hình, kiểm tra vị trí, xóa hàng/cột.
2. `client/src/components/Game.jsx`, `Board.jsx`, `Shapes.jsx`: giao diện, pointer events và kéo thả.
3. `server/coop.js`: kiểm tra nước đi và revision server-authoritative.
4. `server/server.js`: phòng, Socket.IO, reconnect, API điểm tạm.
5. `server/db.js`: Map trong RAM, không có SQLite hoặc Firebase Database.
6. `client/src/utils/memory.js`, `user.js`: state và nickname tạm trong bộ nhớ trang.

## Dữ liệu và giới hạn

Không có database, tài khoản, cookie ứng dụng, localStorage, sessionStorage hoặc lịch sử trận được lưu bởi code mới. Điểm, nickname và phòng chỉ trong RAM; reload trình duyệt tạo phiên mới, server restart/spin-down/deploy xóa dữ liệu server. Bảng xếp hạng chỉ mang tính giải trí; điểm Solo do client gửi, không phải hệ thống chống gian lận. Server giới hạn 128 phòng, 8 người/phòng Co-op, 2 người/phòng Versus và 2.000 hồ sơ tạm (hết hạn sau 6 giờ). Nhà cung cấp hosting có thể giữ log vận hành độc lập với ứng dụng.

## Kiểm thử
```sh
npm --prefix server test
npm --prefix client run build
```

## Triển khai chính thức (maintainer)
Frontend: Firebase Hosting, project `blockblast-mutiple-online`. Backend: Render Free, Singapore. Xem [release guide](docs/firebase-mobile.md). Không commit service account hoặc dữ liệu người chơi. Hướng dẫn chỉ dành cho bản triển khai được cấp phép; mọi người có thể đọc và chạy localhost để học.

## License & Credits

[Worldwide Personal Use Only License v1.0](LICENSE) — sử dụng cá nhân, phi thương mại, toàn cầu, AS IS. Không phải giấy phép mã nguồn mở. Xem [Credits](CREDITS.md) và [third-party licenses](THIRD_PARTY_NOTICES.md). Các quyền bên thứ ba và quyền được cấp hợp lệ trước đây không bị thay đổi.
