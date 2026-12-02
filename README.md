# Daily Tasks

Checklist công việc hàng ngày theo project. PWA + Supabase, deploy trên Vercel.

- Tick task đã xong (gạch ngang).
- Task chưa xong tự dời sang hôm nay khi mở app vào **T2–T6** (T7/CN không dời → còn lại của T6 sang T2). Task bị dời có nhãn `↪ ngày gốc`.
- Đồng bộ realtime giữa các thiết bị (đăng nhập email + mật khẩu).

## Setup

1. **Supabase**: tạo project → SQL Editor → chạy [supabase/schema.sql](supabase/schema.sql).
   - (Tuỳ chọn) Authentication → Providers → Email: tắt *Confirm email* nếu không muốn xác nhận email.
2. Điền `SUPABASE_URL` và `SUPABASE_ANON_KEY` vào [config.js](config.js) (Project Settings → API).
3. **GitHub**: push repo này lên.
4. **Vercel**: Import repo → Framework *Other*, không cần build command → Deploy.
5. **Điện thoại**: mở URL Vercel → Android Chrome: *Cài đặt ứng dụng*; iOS Safari: *Chia sẻ → Thêm vào MH chính*.

Chạy local: `python3 -m http.server 8080` rồi mở http://localhost:8080
