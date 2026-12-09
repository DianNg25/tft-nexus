# TFT Nexus

Web app tiếng Việt gợi ý đội hình từ danh sách tướng Collab của từng trận. Bạn chọn toàn bộ tướng Collab xuất hiện trong trận, kể cả những tướng chưa mua. Bạn cũng có thể khóa các tướng muốn giữ để chúng xuất hiện trong mọi gợi ý.

## Tải app

Mở [GitHub Releases](https://github.com/DianNg25/tft-nexus/releases) và chọn bản phù hợp:

- **Windows 64-bit** — tải và mở `TFT-Nexus-v<phiên-bản>-Windows-x64.exe` trực tiếp. App dùng WebView2 của Microsoft. Nếu máy chưa có runtime, app sẽ hiện nút mở trang tải.
- **Windows, macOS hoặc Linux** — tải `TFT-Nexus-v<phiên-bản>-Offline.html` và mở bằng trình duyệt. Tệp có sẵn giao diện và bộ tính đội hình.
- **Dữ liệu mùa 19** — tải `TFT-Nexus-v<phiên-bản>-Set19-19.1.json`, mở app rồi dùng **Nhập dữ liệu mùa** nếu cần nhập lại dữ liệu.

Hai bản tải về chạy offline. Bạn có thể dùng tệp có hậu tố `-SHA256SUMS.txt` trong bản phát hành để kiểm tra các tệp đã tải.

## Chạy mã nguồn

Cần Node.js 22.12+ (nhánh 22) hoặc Node.js 24 trở lên.

```sh
npm ci
npm run dev
```

Mở địa chỉ Vite in trong terminal. Chạy `npm test` để kiểm thử thuật toán và dữ liệu nhập. Chạy `npm run build` để tạo web tĩnh trong `dist/`, sau đó dùng `npm run preview` để kiểm tra bản build.

Chạy `npm run build:offline` để tạo bản HTML độc lập hoặc chạy `npm run package:windows` trên Windows để tạo tệp `dist-desktop/TFT-Nexus-Windows-x64.exe`. Đóng gói EXE cần NuGet và bộ công cụ Visual Studio C++ x64.

## Sử dụng

- **Meta theo lõi** — chọn lõi trong danh mục để mở thẻ hiệu ứng, bậc, vòng xuất hiện và các đội hình liên quan. Có thể lọc số ô hoặc dùng **Lọc theo trận hiện tại** để áp dụng cấp, lõi, tướng muốn giữ và trạng thái mở khóa.
- **Đội hình theo Ấn** — thêm tối đa 3 Ấn đang có, kể cả nhiều bản cùng loại. App chọn tướng cầm hợp lệ, tính mốc sau khi gắn và báo các Ấn cần thêm người cầm.
- **Đội hình Collab** — chọn tướng thuộc Collab trong trận. Chế độ **Cân bằng** đạt mốc Collab đầu tiên khi khả thi. **Ưu tiên Collab** đạt mốc cao nhất có thể. App cân nhắc meta và các tộc/hệ khác khi xếp hạng các đội hình đạt mốc.

Cấp hiện tại, tướng muốn giữ và tướng đã mở khóa dùng chung trong một trận. Mỗi tab dùng lựa chọn riêng của nó để tính đội hình. Đánh dấu tướng ở **Tướng muốn giữ** cũng tính tướng đó là đã mở khóa. **Trận mới** xóa các lựa chọn của trận.

Chọn **Phương án** để xem vị trí gợi ý trên bàn cờ 4 hàng, 7 cột. Khi tự ghép đội, app dùng vị trí tham chiếu phù hợp với vai trò của từng tướng. Bấm một tướng rồi chọn ô, hoặc kéo tướng sang vị trí mới. Bấm **Về vị trí gợi ý** để đặt lại. Bảng **Tộc hệ** cập nhật icon và màu mốc theo phương án. Mở dòng **tộc hệ chưa kích hoạt** để xem các mốc còn thiếu.

Tab **Đội hình theo Ấn** so sánh mốc trước và sau khi gắn Ấn. Ví dụ, 3 tướng Heartsteel cộng 1 Ấn vẫn ở mốc 3, còn 4 tướng cộng 1 Ấn mở mốc 5. App ưu tiên phương án thực sự mở mốc, sau đó xét tuyến trước, chủ lực, trang bị và đội hình tham chiếu của patch. Mỗi Ấn có người cầm và lý do đề xuất. Ấn Heartsteel ưu tiên tướng tuyến trước tận dụng giáp, kháng phép và Bias. Nếu tướng muốn giữ chặn mốc, app hiển thị mốc hiện tại và số còn thiếu.

**Trang bị gợi ý** ưu tiên chủ lực và tướng chống chịu trên bàn hiện tại. App dùng bộ đồ của đội hình meta khi có dữ liệu phù hợp, rồi dùng thống kê của từng tướng. Gợi ý chừa chỗ cho Ấn đã gán. Tên và icon trang bị có sẵn offline.

Mở **Kỹ năng tướng** để tra nội tại, kỹ năng kích hoạt và điều kiện mở khóa của 94 tướng Mùa 19, kể cả khi dùng offline. Chọn cấp sao để xem giá trị tương ứng. Trên bàn đấu, chọn tướng rồi bấm **Xem kỹ năng** hoặc bấm chuột phải vào tướng. Khi đội hình dùng lõi đổi kỹ năng, app hiển thị hiệu ứng lõi bên cạnh kỹ năng gốc. [Dữ liệu kỹ năng tiếng Việt Mùa 19](https://data.metatft.com/lookups/TFTSet19_latest_vi_vn.json)

Bấm **Sao chép mã** rồi dán vào **Công Cụ Lập Đội** của ĐTCL. Mã Mùa 19 lưu danh sách tối đa 10 tướng. Với dữ liệu mùa tùy chỉnh hoặc đội hình nhiều hơn 10 tướng, dùng **Sao chép danh sách** để lấy tên các tướng. Trang bị và cách nhóm vai trò xem ngay trên bàn đấu trong app.

## Gợi ý theo lõi

Danh mục patch 19.1 hiển thị **94 Bạc, 149 Vàng và 122 Kim Cương**. Dữ liệu có 372 mục, gồm 7 bản nâng cấp nội bộ của Mô Hình Đa Cấp Độ được đánh dấu loại khỏi danh mục. Hai lõi trong danh mục chưa có vòng xuất hiện trong nguồn. Những biến thể Hộp Mù cùng tên được phân biệt bằng vòng chọn và chi phí. Cuộn danh sách để xem toàn bộ lõi. Bấm lõi để đọc mô tả tiếng Việt và vòng có thể xuất hiện. [Nguồn dữ liệu Mùa 19](https://data.metatft.com/lookups/TFTSet19_latest_vi_vn.json)

App đóng gói icon game từ CommunityDragon và CDN MetaTFT. Các icon nguồn dùng chung bảng màu neon được chỉnh theo bậc Bạc, Vàng hoặc Kim Cương. Các lõi có quy tắc xếp đội gồm những nhóm sau.

- **Ấn xác định:** app chọn tướng hợp lệ mang Ấn, tránh đặt lại Ấn lên tướng đã có tộc/hệ đó, rồi tính lại các mốc. Gợi ý giả định tướng cầm Ấn còn ô trang bị.
- **Ấn nhận trong trận:** với lõi có Ấn ngẫu nhiên hoặc Ấn đi kèm tướng, hãy chọn loại Ấn đã nhận để hiện đội hình. Các lõi nhận thêm Ấn ở vòng sau có ô nhập khi Ấn đã về. **Thứ Hạng Tộc Hệ** ưu tiên kích nhiều tộc/hệ không độc nhất và hiển thị số tộc/hệ đang kích so với mốc đầu là 2.
- **Lõi cộng ô:** Cursed Crown cộng 2 ô vào sức chứa của bàn mà vẫn giữ nguyên cấp người chơi.
- **Lõi định hướng:** app tăng ưu tiên cho tướng, nhóm giá vàng hoặc tộc/hệ phù hợp. Đây là điểm ưu tiên để xếp hạng đội hình; app chưa mô phỏng giao tranh.

Mô tả của lõi bao gồm hiệu ứng trao tài nguyên, điều kiện theo vòng và điều kiện combat khi có trong dữ liệu. Mô phỏng kinh tế, giao tranh và phần thưởng trong trận nằm ngoài bộ tính đội hình hiện tại.

## Đội hình meta

Bấm một lõi để xem đội hình ngay. App dùng [nguồn thống kê cộng đồng mùa 19](https://github.com/clutch-ai1/claudeTFTmeloo), hiện patch và giờ dữ liệu, kiểm tra nguồn khi mở phần xem lõi và kiểm tra lại mỗi 15 phút trong lúc phần này đang mở. Khi mất mạng, app vẫn có snapshot đi kèm.

App đối chiếu các lõi đổi vai trò với trang bị, vị trí và số sao trong mẫu để nhận diện đội hình phụ thuộc lõi tướng. Ví dụ, Annie chủ lực cần lõi **Tibbers! Tôi Không Thể Nhìn Thấy Sân Khấu** và Tibbers trên bàn. Các đội hình dùng Annie để chống chịu vẫn có thể phù hợp với lõi khác. Phần **Đánh giá đội hình** hiện điều kiện lõi, tuyến trước, chủ lực tầm xa và cận chiến, cùng các hiệu ứng giảm hồi máu, giáp hoặc kháng phép tìm thấy trong bộ đồ mẫu.

Xếp hạng cân nhắc cả hai tuyến, mốc tộc/hệ, số sao, trang bị, hạng trung bình, tỉ lệ top 4 và số trận khi có dữ liệu. Mức **Mạnh**, **Khá** và **Mỏng** là ước tính từ vai trò, vị trí và trang bị. Số trận ghi nhận lõi được hiển thị riêng khi nguồn cung cấp. Hạng của nhóm đội hình và hạng của phương án theo cấp lấy từ các mẫu tương ứng.

Khi chọn **Lọc theo trận hiện tại**, app tìm cả các phương án được ghi nhận ở cấp đó và kiểm tra số ô, tướng muốn giữ và tướng đã mở khóa. Nếu thiếu phương án phù hợp, app tự ghép theo lõi. Tab Collab dùng meta làm tham chiếu để xếp hạng đội hình sinh từ tướng và mốc tộc/hệ. Số tướng trùng mô tả độ gần với đội hình tham chiếu.

## Dữ liệu mùa

App mở mặc định với **ĐTCL Mùa 19 · Nhạc Hội Muôn Màu · patch 19.1**, gồm 94 tướng và 49 tộc/hệ từ [snapshot dữ liệu cộng đồng](https://github.com/clutch-ai1/claudeTFTmeloo/blob/c35e5dc49d9506284d141a4cdc6d3b1ed806a78d/docs/data.json). Tên tộc/hệ dùng [dữ liệu tiếng Việt mùa 19](https://data.metatft.com/lookups/TFTSet19_latest_vi_vn.json), gồm các tên gốc như Collab, Ionic Spark và Indie. Có thể tìm bằng tên tiếng Việt hoặc tiếng Anh. Sona có Collab cố định và chỉ được tính khi có trên bàn. K/DA giữ đủ mốc tổng sao, còn bộ tính ước tính mỗi tướng ở 1 sao. App dùng trạng thái mở khóa bạn nhập và loại trừ hai biến thể Akali khỏi cùng một đội hình.

Ảnh tướng và các icon thuộc Riot Games. App đóng gói ảnh lớn đã đối chiếu cho 93 tướng, cùng đủ 49 icon tộc/hệ và kiểu màu mốc có trong nguồn. Baron Nashor dùng ảnh cũ 38 × 38 px. Các mốc thiếu kiểu màu dùng nền trung tính. [Nguồn ảnh tướng và mã Mùa 19](https://data.metatft.com/lookups/TFTSet19_latest_en_us.json) · [Ảnh Baron Nashor](https://github.com/clutch-ai1/claudeTFTmeloo/blob/c35e5dc49d9506284d141a4cdc6d3b1ed806a78d/docs/icons/units/baronnashor.png)

Dùng **Nhập dữ liệu mùa** để thay bộ dữ liệu. **Dùng dữ liệu mùa 19** đưa app trở lại snapshot đi kèm. Dữ liệu nhập và lựa chọn trận được lưu trên thiết bị.

```json
{
  "name": "Mùa tùy chỉnh",
  "maxLevel": 2,
  "traits": [
    { "id": "collad", "name": "Collab", "thresholds": [2] },
    { "id": "ho-ve", "name": "Hộ Vệ", "thresholds": [2] }
  ],
  "champions": [
    { "id": "aira", "name": "Aira", "cost": 1, "role": "carry", "traits": ["ho-ve"] },
    { "id": "borin", "name": "Borin", "cost": 2, "role": "tank", "traits": ["ho-ve"] }
  ]
}
```

- `maxLevel` từ 2 đến 12. Danh sách cần ít nhất `maxLevel` tướng và tối đa 120 tướng.
- Mỗi id tộc/hệ và id tướng phải duy nhất trong danh sách tương ứng. Dùng chữ thường không dấu, số, dấu gạch ngang hoặc dấu gạch dưới.
- Khai báo `collad` trong `traits` của bộ dữ liệu. Ở từng tướng, `traits` chứa các tộc/hệ cố định, gồm cả `collad` nếu tướng luôn thuộc Collab. Có thể khai báo `englishName` làm tên tìm kiếm bổ sung. Có thể khai báo `countBy: "stars"` cho các tộc/hệ tính theo tổng sao.
- `role` nhận `tank`, `carry` hoặc `support`. `cost` từ 1 đến 7. Đặt `colladEligible: false` để ẩn một tướng khỏi danh sách chọn Collab.

- `unlockRequired: true` đánh dấu tướng cần mở khóa trong trận. Các mục có chung `exclusiveGroup` chiếm cùng một lựa chọn trong đội hình.

- Có thể thêm `augments` vào dữ liệu tùy chỉnh. Mỗi lõi cần `id`, `name`, `tier` (`silver`, `gold` hoặc `prismatic`). Các trường `description`, `rounds`, `englishName`, `iconKind` và `portraitChampion` dùng để hiển thị. Các trường `emblem`, `focusTrait`, `focusChampion`, `focusCost`, `bonusSlots` điều khiển xếp đội. Dùng `emblemChoices` cho số Ấn cần biết trước khi xếp đội và `maxEmblemChoices` khi lõi có thể trao thêm Ấn sau đó.

- `emblemTraits` liệt kê mã các tộc/hệ có Ấn. Snapshot mùa 19 khai báo 21 loại.
