# World of Trains 🚆

Thế giới 3D thu nhỏ trên trình duyệt với những đoàn tàu chạy quanh bản đồ. Xây bằng [Three.js](https://threejs.org) và [Vite](https://vite.dev). Đây là trang tĩnh, không có backend, nên deploy lên Vercel không bị "ngủ" (không cần wake up).

## Tính năng

- **Theo dõi tàu** (mặc định): camera bám theo đoàn tàu. Kéo chuột phải để xoay, cuộn để zoom. Kéo chuột trái sẽ di chuyển bản đồ và chuyển sang chế độ tự do khám phá.
- **Nhìn từ trên cao**: toàn cảnh cả bản đồ.
- **Ghế cạnh cửa sổ**: ngồi ngẫu nhiên vào một ghế cạnh cửa sổ của một toa bất kỳ và nhìn ra ngoài.
- **Buồng lái**: ngồi ghế lái của một đoàn tàu ngẫu nhiên.
- **Bản đồ nhỏ**: bấm vào để bay tới chỗ đó. **Bấm vào một đoàn tàu** trong cảnh 3D để theo dõi nó.

| Phím | Chức năng |
| --- | --- |
| `1` `2` `3` `4` | Theo dõi / Trên cao / Ghế cửa sổ / Buồng lái |
| `N` | Đổi tàu / đổi chỗ ngồi |
| `Esc` | Quay lại theo dõi |
| `H` | Ẩn/hiện giao diện |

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
  main.js     – renderer, các chế độ camera, điều khiển, HUD, vòng lặp chính
  world.js    – địa hình sinh thủ tục, các tuyến ray, nhà ga, cây, làng, hồ, mây
  trains.js   – mô hình đầu máy và toa khách (có nội thất), lớp Train chạy theo tuyến
  minimap.js  – bản đồ nhỏ 2D
  style.css   – giao diện
```

Mỗi tuyến ray là một đường spline Catmull-Rom khép kín, được lấy mẫu lại mỗi 1 m. Mỗi toa đặt vị trí và hướng theo 2 điểm giá chuyển hướng (bogie) trên ray, nên đoàn tàu uốn theo đường cong một cách tự nhiên.
