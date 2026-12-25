# World of Trains 🚆

Thế giới 3D thu nhỏ trên trình duyệt với những đoàn tàu, nhà ga, đường hầm và phố xá. Xây bằng [Three.js](https://threejs.org) và [Vite](https://vite.dev). Đây là trang tĩnh, không có backend, nên deploy lên Vercel không bị "ngủ" (không cần wake up).

## Tính năng

- **Mạng đường sắt liên thông**: các tuyến nối với nhau bằng ghi. Tới mỗi ghi, tàu chọn ngẫu nhiên hướng đi nên mỗi vòng có thể đi một lộ trình và vào một ga khác.
  - **Tuyến Chính**: vòng điện khí hóa có lưới điện trên cao. Có 2 ga lớn (Trung Tâm, Tây Sơn) với nhiều đường đỗ, và 3 ga tránh (Hoa Sen, Đồi Thông, Mây Trắng) có đường tránh để tàu nhường và vượt nhau.
  - **Tuyến Ngang**: đường tắt một chiều cắt qua giữa vòng, có **Ga Bờ Hồ**. Tàu đi tắt sẽ bỏ qua Hoa Sen và Tây Sơn.
  - **Tuyến Núi**: đường đơn lên núi, nối với tuyến chính bằng **tam giác quay đầu** phía bắc ga Trung Tâm. Có ga tránh Đèo Gió và ga cuối Thung Lũng Mây. Tàu lên núi bằng một nhánh, quay đầu ở ga cuối rồi xuống núi, nhập lại tuyến chính bằng nhánh kia. Chỉ tàu diesel và tàu hơi nước lên núi (không có lưới điện).
  - **Metro số 1 trên cao**: đường đôi trên cầu cạn vòng quanh trung tâm, vượt qua tuyến chính và tuyến núi. Có 4 ga trên cao với mái che, vách kính và tháp thang bộ.
  - **Đường sắt siêu tốc**: cầu cạn đường đôi băng ngang thung lũng phía nam, hai đầu chui vào hầm xuyên núi.
- **12 đoàn tàu**:
  - Tàu khách nhanh SE1, SE3 kéo bằng đầu máy điện; tàu cao tốc Sao Băng có hai đầu máy
  - Tàu hàng H12 (một đầu máy diesel) và H14 (hai đầu máy): toa container, toa xi téc, toa kín
  - Tàu hơi nước du lịch Di Sản có toa than và toa khách cổ, nhả khói
  - Hai tàu tự hành diesel (DMU) và tàu điện ngoại ô EMU dừng mọi ga
  - 2 đoàn metro, mỗi chiều 1 đoàn
  - **Tia Chớp 400**: tàu siêu tốc luôn chạy 400 km/h, cứ vài chục giây lại lao ngang bản đồ
- **Điều độ chạy tàu** (mạng được chia thành các đoạn ray và ghi):
  - Mỗi đoạn ray và mỗi ghi chỉ cho một tàu chiếm. Tàu phải giữ được đoạn phía trước mới được chạy vào. Ở ghi, khoảng an toàn được đo theo hình học thực tế của chỗ hai đường ray chạy sát nhau.
  - Tàu chậm vào đường tránh nhường tàu nhanh vượt.
  - Vùng núi giới hạn tối đa 2 tàu cùng lúc nên tàu lên và xuống luôn tránh được nhau ở Đèo Gió, không bao giờ kẹt.
- **Đường hầm**: tàu chui vào núi, biến mất và ló ra ở phía bên kia. Có **cầu thép** qua sông.
- **Giao thông nhiều tầng**:
  - Mặt đất: đường bộ và đường sắt. Có 3 đường ngang lát tấm cao su ngang mặt ray: khi tàu đến gần thì đèn đỏ nhấp nháy, chuông kêu, gác chắn hạ xuống và xe dừng trước vạch.
  - Hai cầu vượt đưa đường vành đai qua trên tuyến chính, có dốc dẫn, tường chắn và trụ cầu.
  - Metro trên cầu cạn (cao ~10 m) và đường cao tốc trên cao 4 làn (cao ~20 m). Gần ga Trung Tâm có chỗ ba tầng chồng lên nhau.
  - Xe: sedan, hatchback, SUV, taxi, xe buýt, xe tải, xe điện, xe máy có người lái. Thân xe bo tròn, có hốc bánh xe, mâm và gương. Xe nghiêng theo dốc cầu.
- **Phố xá kiểu Việt Nam**:
  - Nhà ống có ban công và bồn nước inox, biệt thự mái ngói, nhà cấp 4.
  - Chung cư ở khu trung tâm.
  - Nhà ga kiểu Pháp màu vàng, ga lớn có tháp đồng hồ.
- **Ngày/đêm**: mặt trời, mặt trăng và sao. Ban đêm cửa sổ nhà và toa tàu sáng đèn, tàu bật đèn pha.
- **Âm thanh ghi âm thật** (Wikimedia Commons, xem [public/sounds/CREDITS.md](public/sounds/CREDITS.md)):
  - Còi thật cho từng loại tàu: còi hơi AirChime K5LA cho tàu diesel, Makrofon cho tàu điện, còi tàu Nhật cho tàu cao tốc, còi EMU cho metro, còi railcar cho DMU, còi đầu máy hơi nước.
  - Tiếng bánh xe thu trong toa tàu, tiếng máy diesel, tiếng phì phò của đầu máy hơi nước. Tốc độ phát và âm lượng thay đổi theo tốc độ tàu.
  - Có Doppler khi tàu chạy qua, âm thanh đến trễ theo khoảng cách, tiếng vọng từ đồi núi, tiếng vang trong hầm.
  - Mô-tơ điện, tiếng bánh rít ở đường cong và chuông đường ngang vẫn là âm thanh tổng hợp. Nếu trình duyệt không giải mã được file ghi âm, game tự dùng âm thanh tổng hợp thay thế.
- **UFO**: thỉnh thoảng một đĩa bay xuất hiện trên trời trước mặt bạn, lơ lửng khoảng 2 giây rồi vút đi mất.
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
  network.js      – mạng đường sắt dạng đồ thị: đoạn ray, ghi, khoảng an toàn ở ghi
  trains.js       – điều độ chạy tàu: giữ đoạn ray, chọn hướng ngẫu nhiên ở ghi, nhường đường, đảo đầu, khói tàu hơi nước
  ufo.js          – đĩa bay thỉnh thoảng ghé qua
  roads.js        – đường bộ, đường ngang có gác chắn, xe cộ
  buildings.js    – nhà cửa (mặt tiền vẽ bằng canvas, cửa sổ sáng đèn về đêm), nhà ga kiểu Pháp
  audio.js        – âm thanh bằng WebAudio: phát bản ghi âm thật, âm thanh tổng hợp làm dự phòng
  env.js, night.js – bầu trời, chu kỳ ngày/đêm
  minimap.js      – bản đồ nhỏ 2D
```

Mỗi tuyến ray là một đường spline Catmull-Rom được lấy mẫu lại mỗi 1 m. Trong vùng ga, các làn phụ tách khỏi đường chính bằng đường cong chữ S. Mỗi toa đặt vị trí và hướng theo 2 điểm giá chuyển hướng (bogie) trên ray, nên đoàn tàu uốn theo đường cong và rẽ vào đường tránh một cách tự nhiên.
