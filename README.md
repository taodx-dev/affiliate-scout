# affiliate-scout

Tìm sản phẩm tiếp thị liên kết, chia đều chúng vào các bài viết và kiểm tra
backlink. Dùng được như lệnh trong terminal hoặc thư viện TypeScript.

_English: find affiliate products from Shopee, TikTok Shop, AccessTrade, product
feeds and shop pages, spread them evenly across articles, and check backlinks.
Run `affiliate-scout --help` for the commands._

## Cài đặt

Cần Node.js 20 trở lên.

```bash
npm install -g https://github.com/taodx-dev/affiliate-scout/releases/download/v0.1.0/affiliate-scout-0.1.0.tgz
```

## Lấy sản phẩm

```bash
affiliate-scout products shopee --keyword "tai nghe"
```

```bash
affiliate-scout products tiktok --keyword "tai nghe"
```

```bash
affiliate-scout products accesstrade --domain lazada.vn --keyword "chuột"
```

```bash
affiliate-scout products feed san-pham.csv
```

```bash
affiliate-scout products page https://shop.example/danh-muc --template "https://mang-tiep-thi.example/go?url={url}"
```

Thêm `--csv` hoặc `--json` để xuất dữ liệu, `--limit 50` để lấy nhiều hơn.

| Nguồn         | Cần gì                                             | Link có sẵn hoa hồng                    |
| ------------- | -------------------------------------------------- | --------------------------------------- |
| `shopee`      | App ID và Secret trong trang Shopee Affiliate      | Có                                      |
| `tiktok`      | Token AccessTrade, đã tham gia chiến dịch TikTok   | Lệnh `link --via tiktok`                |
| `accesstrade` | Token AccessTrade, đã tham gia chiến dịch của shop | Có                                      |
| `feed`        | File hoặc link CSV, TSV, JSON, XML Google Merchant | Nếu feed có cột link, hoặc `--template` |
| `page`        | Trang sản phẩm có dữ liệu có cấu trúc cho Google   | Dùng `--template`                       |

Khóa được đọc từ biến môi trường, không truyền qua dòng lệnh:

```bash
export ACCESSTRADE_TOKEN=... SHOPEE_APP_ID=... SHOPEE_APP_SECRET=...
```

Phần Shopee và AccessTrade được viết theo tài liệu và kiểm tra bằng dữ liệu
mẫu, chưa chạy với tài khoản thật. Nếu gặp lỗi, hãy mở issue.

## Kiểm tra backlink

```bash
affiliate-scout backlinks --site example.com --brand "Tên thương hiệu" --from danh-sach.txt --dead-links
```

Với mỗi trang trong danh sách, lệnh cho biết:

- Trang có link về web của bạn không, link follow hay nofollow, chữ hiển thị là gì.
- Trang có nhắc tên bạn mà chưa gắn link không. Bạn có thể nhờ họ thêm link.
- Trang có link hỏng nào không. Bạn có thể đề nghị thay bằng bài của mình.
- Trang nhận bài hợp tác hoặc trang liên hệ của họ ở đâu.

Công cụ **không** tự đăng link lên web khác. Google xem đó là spam và có thể hạ
thứ hạng web được trỏ tới.

## Từ khóa đang được tìm

```bash
affiliate-scout trends
```

Lấy từ RSS công khai của Google Trends, có số lượt tìm ước lượng.

## Chia sản phẩm vào bài viết

```ts
import { pickProducts, spreadPositions } from 'affiliate-scout';

const chosen = pickProducts(
  { id: article.slug, keywords: article.tags, exclude: alreadyInArticle },
  products.map((p) => ({ id: p.id, text: `${p.name} ${p.category}` })),
  { count: 3, seed: '2026-01-01' },
);

const positions = spreadPositions(article.blocks.length, chosen.length, {
  canFollow: (i) => article.blocks[i].type === 'p',
});
```

- Sản phẩm được chọn ngẫu nhiên, sản phẩm hợp từ khóa của bài có cơ hội gấp mười lần.
- Một bài giữ nguyên sản phẩm cho tới khi đổi `seed`, nên cache và Google không
  thấy trang thay đổi liên tục.
- Mỗi bài tự chọn riêng nên càng nhiều bài, số lần hiện của các sản phẩm càng đều.
  Hàm `exposure()` đếm trước mỗi sản phẩm sẽ hiện ở bao nhiêu bài.

Nhớ gắn `rel="sponsored"` cho link tiếp thị và báo cho người đọc biết.

## Công cụ này không làm gì

- Không vượt CAPTCHA hay các lớp chặn bot. Trang nào chặn thì báo lỗi và dừng.
- Không lấy dữ liệu từ Facebook, vì Facebook cấm thu thập tự động khi chưa được
  cho phép.
- Tôn trọng `robots.txt` và nghỉ một giây giữa hai lần tải cùng một trang web.

## Phát triển

```bash
pnpm install && pnpm check && pnpm test
```

Giấy phép [MIT](LICENSE).
