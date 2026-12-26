# World of Trains 🚆

Thế giới 3D thu nhỏ trên trình duyệt với những đoàn tàu, nhà ga, đường hầm và phố xá. Xây bằng [Three.js](https://threejs.org) và [Vite](https://vite.dev). Đây là trang tĩnh, không có backend, nên deploy lên Vercel không bị "ngủ" (không cần wake up).

## Tính năng

- **Mạng đường sắt liên thông**: các tuyến nối với nhau bằng ghi. Tới mỗi ghi, tàu chọn ngẫu nhiên hướng đi nên mỗi vòng có thể đi một lộ trình và vào một ga khác.
  - **Tuyến Chính**: vòng điện khí hóa có lưới điện trên cao. Có 2 ga lớn (Trung Tâm, Tây Sơn) với nhiều đường đỗ, và 3 ga tránh (Hoa Sen, Đồi Thông, Mây Trắng) có đường tránh để tàu nhường và vượt nhau.
  - **Tuyến Ngang**: đường tắt một chiều cắt qua giữa vòng, có **Ga Bờ Hồ**. Tàu đi tắt sẽ bỏ qua Hoa Sen và Tây Sơn.
  - **Tuyến Núi**: đường đơn lên núi, nối với tuyến chính bằng **tam giác quay đầu** phía bắc ga Trung Tâm. Có ga tránh Đèo Gió và ga cuối Thung Lũng Mây. Tàu lên núi bằng một nhánh, quay đầu ở ga cuối rồi xuống núi, nhập lại tuyến chính bằng nhánh kia. Chỉ tàu diesel và tàu hơi nước lên núi (không có lưới điện).
  - **Metro số 1 trên cao**: đường đôi trên cầu cạn vòng quanh trung tâm, vượt qua tuyến chính và tuyến núi. Có 4 ga trên cao với mái che, vách kính và tháp thang bộ.
  - **Đường sắt siêu tốc**: cầu cạn đường đôi băng ngang thung lũng phía nam, hai đầu chui vào hầm xuyên núi.
  - **Tuyến Đèo**: đường leo núi một chiều ở vùng núi phía bắc, song song với Hầm Đồi Bắc của tuyến chính. Tách khỏi tuyến chính sau ga Đồi Thông, lên dốc 2,7 % qua một **vòng xoắn ốc**: đường tàu chạy vòng quanh một quả đồi rồi vắt qua chính nó trên cầu đá vòm. Sau đó tuyến men theo sườn núi lên **Ga Đỉnh Đèo** (cao 26 m) ở yên ngựa giữa hai đỉnh núi, rồi xuống dốc 3,3 % qua hai cầu cạn đá và nhập lại tuyến chính sau ga Mây Trắng. Có hào xẻ núi lộ đá, nền đắp đất và làng nhỏ ở ga đèo. Tuyến không có lưới điện, nên tàu diesel và tàu hơi nước tự chọn ngẫu nhiên chui hầm hay leo đèo.
- **13 đoàn tàu**:
  - Tàu khách nhanh SE1, SE3 kéo bằng đầu máy điện; tàu cao tốc Sao Băng có hai đầu máy
  - Tàu hàng H12 (một đầu máy diesel) và H14 (hai đầu máy): toa container, toa xi téc, toa kín
  - Tàu hơi nước du lịch Di Sản có toa than và toa khách cổ, nhả khói
  - Hai tàu tự hành diesel (DMU) và tàu điện ngoại ô EMU dừng mọi ga
  - Tàu khách địa phương **Đèo Mây D9** (đầu máy diesel và 3 toa), thích đi Tuyến Đèo
  - 2 đoàn metro, mỗi chiều 1 đoàn
  - **Tia Chớp 400**: tàu siêu tốc luôn chạy 400 km/h, cứ vài chục giây lại lao ngang bản đồ
- **Điều độ chạy tàu** (mạng được chia thành các đoạn ray và ghi):
  - Mỗi đoạn ray và mỗi ghi chỉ cho một tàu chiếm. Tàu phải giữ được đoạn phía trước mới được chạy vào. Ở ghi, khoảng an toàn được đo theo hình học thực tế của chỗ hai đường ray chạy sát nhau.
  - Tàu chậm vào đường tránh nhường tàu nhanh vượt.
  - Vùng núi giới hạn tối đa 2 tàu cùng lúc nên tàu lên và xuống luôn tránh được nhau ở Đèo Gió, không bao giờ kẹt.
  - **Leo dốc**: lên dốc thì tàu chậm lại, nhất là tàu hàng nặng và tàu hơi nước. Động cơ làm việc hết sức nên tiếng máy gầm to hơn. Xuống dốc thì tàu hãm giữ tốc độ. Bảng thông tin hiện độ dốc đang leo.
- **Đường hầm**: tàu chui vào núi, biến mất và ló ra ở phía bên kia. Có **cầu thép** qua sông.
- **Giao thông nhiều tầng**:
  - Mặt đất: đường bộ và đường sắt. **Đường Song Hành Ga Trung Tâm** chạy dọc đường tàu xuyên qua thành phố, vòng ra sau nhà ga. **Đường Ven Tuyến Ngang** chạy song song với tuyến tàu qua Ga Bờ Hồ, nối Vành Đai Đông với Vành Đai Tây. Phố ga cũng có xe chạy. Trong hai khu phố Trung Tâm và Tây Sơn có thêm **các phố nội khu** song song (Phố Hoa Sữa, Phố Bàng Lăng, Phố Phượng Vĩ…), hai đầu nối vào đường lớn. Mọi đường mặt đất đều nối liền thành một mạng, không có đầu đường cụt bỏ giữa đồng. Tới chỗ giao nhau, xe đi tiếp hoặc rẽ sang đường khác: xe giảm tốc, chạy theo một đường cong mượt từ làn đang đi sang làn mới và chờ khi làn đó còn xe. Giao lộ được lát một mặt nhựa liền (vạch kẻ dừng ở mép giao lộ), đường nhánh có vạch nhường đường. Mặt đất quanh đường được san phẳng đủ rộng nên cỏ không đè lên mặt đường ở sườn đồi. Có 3 đường ngang lát tấm cao su ngang mặt ray: khi tàu đến gần thì đèn đỏ nhấp nháy, chuông kêu, gác chắn hạ xuống và xe dừng trước vạch.
  - Hai cầu vượt đưa đường vành đai qua trên tuyến chính, có dốc dẫn, tường chắn và trụ cầu.
  - Metro trên cầu cạn (cao ~10 m) và đường cao tốc trên cao 4 làn (cao ~20 m). Gần ga Trung Tâm có chỗ ba tầng chồng lên nhau.
  - Xe: sedan, hatchback, SUV, taxi, xe buýt, xe tải và xe điện. Thân xe bo tròn, có hốc bánh xe, mâm và gương. Xe nghiêng theo dốc cầu.
- **Phố xá kiểu Việt Nam**:
  - Nhà ống có ban công và bồn nước inox, biệt thự mái ngói, nhà cấp 4. Nhà mọc dọc hai bên mọi con phố, kể cả phố nội khu, nên lòng khu phố kín nhà thay vì bỏ trống.
  - Chung cư ở khu trung tâm.
  - Nhà ga kiểu Pháp màu vàng, ga lớn có tháp đồng hồ.
- **Ngày/đêm**: mặt trời, mặt trăng và sao. Ban đêm cửa sổ nhà và toa tàu sáng đèn, tàu bật đèn pha.
- **Âm thanh ghi âm thật** (Wikimedia Commons, xem [public/sounds/CREDITS.md](public/sounds/CREDITS.md)):
  - Còi thật cho từng loại tàu: còi hơi AirChime K5LA cho tàu diesel, Makrofon cho tàu điện, còi tàu Nhật cho tàu cao tốc, còi EMU cho metro, còi railcar cho DMU, còi hơi của đầu máy P-8.
  - **Động cơ**: máy diesel có hai lớp ghi âm, máy nổ không tải (đầu máy Dr16) và máy kéo nặng (đầu máy GM 664). Hai lớp trộn với nhau theo mức tải, nên lúc leo đèo máy gầm lên. Tàu hơi nước có tiếng phì phò khi chạy đều và tiếng xả hơi dồn dập khi kéo nặng, nhịp xả theo vòng quay bánh xe. Đầu máy điện có tiếng biến áp và quạt gió (đầu máy Taurus).
  - **Ngồi trong toa**: nghe tiếng thu trong toa tàu thật của đúng loại tàu: Shinkansen cho tàu cao tốc, tàu điện cho metro và EMU, toa khách kéo bằng đầu máy cho các tàu khác. Tiếng đóng cửa khi tàu rời ga.
  - **Đường phố**: tiếng xe cộ và còi xe khi ở gần đường. Chuông đường ngang ghi âm thật.
  - Tiếng bánh xe, tốc độ phát và âm lượng thay đổi theo tốc độ tàu. Có Doppler khi tàu chạy qua, âm thanh đến trễ theo khoảng cách, tiếng vang trong hầm, tiếng vọng dài khi ở thung lũng núi.
  - Mô-tơ điện và tiếng bánh rít ở đường cong vẫn là âm thanh tổng hợp. Nếu trình duyệt không giải mã được file ghi âm, game tự dùng âm thanh tổng hợp thay thế.
- **UFO**: thỉnh thoảng một đĩa bay xuất hiện trên trời trước mặt bạn, lơ lửng khoảng 2 giây rồi vút đi mất.
- **Tàu tự kéo còi**:
  - Khi sắp vào hầm, sắp qua đường ngang, sắp lên cầu trên đèo, khi rời ga, khi sắp vào ga và khi vượt tàu khác.
  - Mỗi loại tàu có tiếng còi hoặc tiếng còi hơi riêng.
- **Điều khiển tốc độ**: giữ `W`/`S` (hoặc nút `+`/`−`) để tăng/giảm tốc đoàn tàu đang xem. Khi thả ra, tốc độ dần về mức chuẩn.

### Góc nhìn

- **Theo dõi tàu** (mặc định): camera bám theo đoàn tàu. Kéo chuột phải để xoay, cuộn để zoom. Kéo chuột trái sẽ di chuyển bản đồ và chuyển sang chế độ tự do khám phá.
- **Nhìn từ trên cao**: toàn cảnh cả bản đồ.
- **Ghế cạnh cửa sổ**: ngồi ngẫu nhiên vào một ghế cạnh cửa sổ của một toa khách bất kỳ. Chỉ chọn ghế nằm ngay giữa ô cửa sổ, mắt ngả vào phía trong một chút, nên thấy cả khung cửa, ghế phía trước và một phần toa, không bị trụ giữa hai cửa sổ che mất.
- **Buồng lái**: ngồi ghế lái (bên phải) của một đoàn tàu ngẫu nhiên, nhìn hơi chúc xuống để thấy bàn điều khiển, màn hình, tay ga và tay hãm. Đầu máy diesel có ghế cao để nhìn qua mui máy. Khi tàu đảo đầu, người lái tự chuyển sang buồng lái phía bên kia.
- **Lái xe** (chỉ trên máy tính): bạn nhận một chiếc xe con màu đỏ, đặt ở làn phải của con đường gần chỗ đang xem nhất, rồi tự lái đi dạo trong phố. Xe chạy theo mặt đất và mặt đường (lên cầu vượt, qua đường ngang), có thể ra khỏi đường. Nhà cửa, trụ cầu cạn, cây, sông hồ, dốc quá đứng và gác chắn đường ngang đang hạ sẽ chặn xe lại. Xe tự lái trên đường biết phanh lại khi xe bạn đỗ chắn phía trước. Nếu để tàu đâm vào, xe được đưa về con đường gần nhất vừa đi. Có đồng hồ tốc độ, số, mũi tên đỏ trên bản đồ nhỏ, đèn pha ban đêm và tiếng máy xe ghi âm thật (Lada 1500), cao độ tiếng máy đổi theo số. Hai góc nhìn: sau xe và ghế lái. Trên điện thoại và máy tính bảng, nút này được ẩn.
- **Bản đồ nhỏ**: bấm vào để bay tới chỗ đó. **Bấm vào một đoàn tàu** trong cảnh 3D để theo dõi nó.
- **Trên điện thoại** (dọc hoặc ngang): giao diện gọn lại, bảng thông tin không che bản đồ nhỏ. Đồng hồ thu thành một nút nhỏ, chạm vào để mở thanh chỉnh giờ. Nút tăng/giảm tốc to hơn cho dễ bấm, và nút 👁 ẩn/hiện giao diện thay cho phím `H`. Khi cầm ngang, thanh công cụ chỉ hiện biểu tượng.

| Phím | Chức năng |
| --- | --- |
| `1` `2` `3` `4` `5` | Theo dõi / Trên cao / Ghế cửa sổ / Buồng lái / Lái xe (chỉ trên máy tính) |
| `W` `S` / `↑` `↓` (giữ) | Tăng / giảm tốc tàu đang xem |
| `N` | Đổi tàu / đổi chỗ ngồi |
| `C` | Tự kéo còi (không bắt buộc, tàu tự kéo còi) |
| `T` | Dừng / cho chạy thời gian |
| `M` | Bật / tắt âm thanh |
| `Esc` | Quay lại theo dõi |
| `H` | Ẩn/hiện giao diện |

Khi lái xe:

| Phím | Chức năng |
| --- | --- |
| `W` / `↑` | Ga |
| `S` / `↓` | Phanh, đứng yên thì lùi |
| `A` `D` / `←` `→` | Đánh lái |
| `Space` | Phanh tay |
| `C` | Bấm còi |
| `V` | Đổi camera sau xe / ghế lái |
| Kéo chuột, cuộn | Xoay camera, zoom |
| `Esc` | Xuống xe (về chế độ tự do khám phá) |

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
  world.js        – địa hình (đào/đắp theo độ dốc tuyến đèo), sông hồ, đường ray, cầu thép, cầu đá vòm, hầm, lưới điện, nhà ga, cây, mây
  rollingstock.js – mô hình đầu máy và toa (có nội thất), gộp mỗi toa thành vài draw call
  network.js      – mạng đường sắt dạng đồ thị: đoạn ray, ghi, khoảng an toàn ở ghi
  trains.js       – điều độ chạy tàu: giữ đoạn ray, chọn hướng ngẫu nhiên ở ghi, nhường đường, đảo đầu, khói tàu hơi nước
  ufo.js          – đĩa bay thỉnh thoảng ghé qua
  roads.js        – đường bộ, đường ngang có gác chắn, xe cộ
  car.js          – xe con người chơi tự lái: vật lý đơn giản, va chạm, bị tàu đâm thì đưa về đường
  buildings.js    – nhà cửa (mặt tiền vẽ bằng canvas, cửa sổ sáng đèn về đêm), nhà ga kiểu Pháp
  audio.js        – âm thanh bằng WebAudio: phát bản ghi âm thật, âm thanh tổng hợp làm dự phòng
  env.js, night.js – bầu trời, chu kỳ ngày/đêm
  minimap.js      – bản đồ nhỏ 2D
```

Mỗi tuyến ray là một đường spline Catmull-Rom được lấy mẫu lại mỗi 1 m. Trong vùng ga, các làn phụ tách khỏi đường chính bằng đường cong chữ S. Mỗi toa đặt vị trí và hướng theo 2 điểm giá chuyển hướng (bogie) trên ray, nên đoàn tàu uốn theo đường cong và rẽ vào đường tránh một cách tự nhiên.
