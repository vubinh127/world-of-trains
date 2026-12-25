# World of Trains 🚆

Thế giới 3D thu nhỏ trên trình duyệt với những đoàn tàu, nhà ga, đường hầm và phố xá. Xây bằng [Three.js](https://threejs.org) và [Vite](https://vite.dev). Đây là trang tĩnh, không có backend, nên deploy lên Vercel không bị "ngủ" (không cần wake up).

## Tính năng

- **Hai tuyến đường sắt**:
  - **Tuyến Chính**: tuyến điện khí hóa có lưới điện trên cao, hình dạng tự do (không phải vòng tròn). Có 2 ga lớn (Trung Tâm, Tây Sơn) với nhiều đường đỗ để nhiều đoàn tàu cùng vào ga, và 3 ga tránh (Hoa Sen, Đồi Thông, Mây Trắng) có thêm đường nhánh để tàu tránh và vượt nhau.
  - **Tuyến Núi**: đường đơn xuyên qua dãy núi, có ga tránh Đèo Gió ở giữa và ga cuối Thung Lũng Mây trong một thung lũng sau núi. Tàu đảo đầu ở hai ga cuối.
- **6 đoàn tàu, 5 loại đầu máy**:
  - Tàu khách nhanh kéo bằng đầu máy điện
  - Tàu cao tốc có hai đầu máy
  - Tàu hàng kéo bằng đầu máy diesel (toa container, toa xi téc, toa kín)
  - Tàu hơi nước du lịch có toa than và toa khách cổ, nhả khói
  - Hai tàu tự hành diesel (DMU) chạy trên tuyến núi
- **Điều độ chạy tàu**:
  - Tàu chậm vào đường tránh nhường tàu nhanh vượt.
  - Trên tuyến đơn, tàu chiếm khu gian và chờ tàu ngược chiều.
  - Tàu giữ khoảng cách với tàu phía trước, giảm tốc khi qua ghi.
- **Đường hầm**: tàu chui vào núi, biến mất và ló ra ở phía bên kia. Có **cầu thép** qua sông.
- **Giao thông đường bộ**:
  - Trên đường có ô tô, taxi xanh ngọc, xe buýt, xe tải và xe điện du lịch.
  - Có 5 đường ngang. Khi tàu đến gần thì đèn đỏ nhấp nháy, chuông kêu, gác chắn hạ xuống và xe dừng trước vạch.
- **Phố xá kiểu Việt Nam**:
  - Nhà ống có ban công và bồn nước inox, biệt thự mái ngói, nhà cấp 4.
  - Chung cư ở khu trung tâm.
  - Nhà ga kiểu Pháp màu vàng, ga lớn có tháp đồng hồ.
- **Ngày/đêm**: mặt trời, mặt trăng và sao. Ban đêm cửa sổ nhà và toa tàu sáng đèn, tàu bật đèn pha.
- **Âm thanh sinh thủ tục**, mô phỏng theo âm thanh thật:
  - Tiếng ray "cạch cạch" theo từng trục bánh qua mối nối, tiếng bánh rít ở đường cong, tiếng gió.
  - Tiếng mô-tơ điện, máy diesel, tiếng xình xịch của tàu hơi nước, tiếng vang trong hầm.
- **Tàu tự kéo còi**:
  - Khi sắp vào hầm, sắp qua đường ngang, khi rời ga, khi sắp vào ga và khi vượt tàu khác.
  - Mỗi loại tàu có tiếng còi hoặc tiếng còi hơi riêng.
- **Điều khiển tốc độ**: giữ `W`/`S` (hoặc nút `+`/`−`) để tăng/giảm tốc đoàn tàu đang xem. Khi thả ra, tốc độ dần về mức chuẩn.

### Góc nhìn

- **Theo dõi tàu** (mặc định): camera bám theo đoàn tàu. Kéo chuột phải để xoay, cuộn để zoom. Kéo chuột trái sẽ di chuyển bản đồ và chuyển sang chế độ tự do khám phá.
- **Nhìn từ trên cao**: toàn cảnh cả bản đồ.
- **Ghế cạnh cửa sổ**: ngồi ngẫu nhiên vào một ghế cạnh cửa sổ của một toa khách bất kỳ.
- **Buồng lái**: ngồi ghế lái của một đoàn tàu ngẫu nhiên. Khi tàu đảo đầu, người lái tự chuyển sang buồng lái phía bên kia.
- **Bản đồ nhỏ**: bấm vào để bay tới chỗ đó. **Bấm vào một đoàn tàu** trong cảnh 3D để theo dõi nó.

| Phím | Chức năng |
| --- | --- |
| `1` `2` `3` `4` | Theo dõi / Trên cao / Ghế cửa sổ / Buồng lái |
| `W` `S` / `↑` `↓` (giữ) | Tăng / giảm tốc tàu đang xem |
| `N` | Đổi tàu / đổi chỗ ngồi |
| `C` | Tự kéo còi (không bắt buộc, tàu tự kéo còi) |
| `T` | Dừng / cho chạy thời gian |
| `M` | Bật / tắt âm thanh |
| `Esc` | Quay lại theo dõi |
| `H` | Ẩn/hiện giao diện |

Tham số URL: `?t=20` đặt giờ (và dừng thời gian), `?debug` mở `window.__wot` để gỡ lỗi.

## Chạy ở máy

```bash
npm install
npm run dev       # http://localhost:5173
npm run build     # build ra thư mục dist/
npm run preview   # xem thử bản build
```

## Deploy lên Vercel

**Cách 1: qua GitHub (khuyên dùng)**
1. Push repo này lên GitHub.
2. Vào [vercel.com/new](https://vercel.com/new) và import repo. Vercel tự nhận ra Vite (`vercel.json` đã cấu hình sẵn).
3. Bấm Deploy. Mỗi lần push sau sẽ tự deploy lại.

**Cách 2: dùng CLI**
```bash
npm i -g vercel
vercel          # bản preview
vercel --prod   # bản production
```

> Cũng chạy được trên Render dưới dạng **Static Site**: Build command `npm install && npm run build`, Publish directory `dist`. Static Site trên Render cũng không bị ngủ.

## Cấu trúc code

```
src/
  main.js         – renderer, các chế độ camera, điều khiển, HUD, âm thanh và còi tự động, vòng lặp chính
  layout.js       – bản đồ mạng lưới: tuyến, nhà ga, ga tránh, đường bộ
  track.js        – spline đường ray, vùng ga/làn tránh, hàm sweep dựng hình theo tuyến
  world.js        – địa hình, sông hồ, đường ray, cầu, hầm, lưới điện, nhà ga, cây, mây
  rollingstock.js – mô hình đầu máy và toa (có nội thất), gộp mỗi toa thành vài draw call
  trains.js       – điều độ chạy tàu: chọn làn, nhường đường, khu gian, đảo đầu, khói tàu hơi nước
  roads.js        – đường bộ, đường ngang có gác chắn, xe cộ
  buildings.js    – nhà cửa (mặt tiền vẽ bằng canvas, cửa sổ sáng đèn về đêm), nhà ga kiểu Pháp
  audio.js        – âm thanh sinh thủ tục bằng WebAudio
  env.js, night.js – bầu trời, chu kỳ ngày/đêm
  minimap.js      – bản đồ nhỏ 2D
```

Mỗi tuyến ray là một đường spline Catmull-Rom được lấy mẫu lại mỗi 1 m. Trong vùng ga, các làn phụ tách khỏi đường chính bằng đường cong chữ S. Mỗi toa đặt vị trí và hướng theo 2 điểm giá chuyển hướng (bogie) trên ray, nên đoàn tàu uốn theo đường cong và rẽ vào đường tránh một cách tự nhiên.
