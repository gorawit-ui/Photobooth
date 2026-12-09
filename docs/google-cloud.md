# TDFB Photo Booth บน Google Cloud (ทำทั้งหมดผ่าน Cloud Shell)

คู่มือนี้พาตั้งแต่ project ว่าง ๆ ไปจนถึงเว็บที่ใช้งานจริง พร้อม **Login with Slack** ทุกคำสั่งรันใน **Cloud Shell** มีขั้นเดียวที่ต้องทำในหน้าเว็บของ Slack คือสร้าง Slack app (ขั้นที่ 4)

## ภาพรวม
```
                 ┌──────────── Cloud Run (asia-southeast1) ────────────┐
ทีมงาน / ตู้ ──▶ │  Login with Slack (oauth2-proxy)  ──▶  เว็บ Photobooth │
                 │  /photo.html (หน้ารับรูปจาก QR) เปิดได้โดยไม่ต้อง login │
                 └──────────────────────────────────────────────────────┘
เว็บ ──(ส่งรูปหลังถ่าย)──▶ Apps Script ──▶ Google Drive โฟลเดอร์งาน ──▶ QR ให้น้อง ๆ สแกน
```
| ส่วน | อยู่ที่ไหน | ทำโดย |
|---|---|---|
| เว็บ + Login with Slack | Cloud Run | `deploy/gcp-deploy.sh`, `deploy/gcp-slack-login.sh` |
| Image ของเว็บ | Artifact Registry | สคริปต์สร้างให้ |
| Client Secret ของ Slack | Secret Manager | สคริปต์เก็บให้ |
| รูปที่ถ่าย | Google Drive (Apps Script) | ทำไว้แล้ว (`drive/README.md`) |

**API ที่สคริปต์เปิดให้อัตโนมัติ:** Cloud Run, Cloud Build, Artifact Registry, Secret Manager ไม่ต้องเปิดเองในหน้า Console

---

## ขั้นที่ 1: เปิด Cloud Shell และเลือก project
1. เข้า https://console.cloud.google.com → เลือก project ที่ทีมเปิดให้ (มุมซ้ายบน)
2. กดไอคอน **Cloud Shell** `>_` มุมขวาบน รอหน้าต่าง terminal ด้านล่างเปิด
3. ตั้ง project (ดู Project ID ได้จากหน้า Dashboard):
   ```bash
   gcloud config set project <PROJECT_ID>
   ```
4. เช็กว่าสิทธิ์พอ: ต้องขึ้น `roles/owner` หรือ `roles/editor`
   ```bash
   gcloud projects get-iam-policy $(gcloud config get-value project) \
     --flatten="bindings[].members" --filter="bindings.members:$(gcloud config get-value account)" \
     --format="value(bindings.role)"
   ```

## ขั้นที่ 2: เอาโค้ดลง Cloud Shell
repo เป็น private Cloud Shell จึงต้องยืนยันตัวตนกับ GitHub ก่อน GitHub **ไม่รับรหัสผ่านปกติ** ในขั้นนี้ ต้องใช้ **Personal Access Token (PAT)** แทน

**ไม่จำเป็นต้องย้าย repo ไป organization ก่อน** deploy จาก repo ไหนก็ได้ (ดูหัวข้อ "ถ้าย้าย repo ภายหลัง" ด้านล่าง)

### 2.1 สร้าง token บน GitHub (ครั้งเดียว ประมาณ 2 นาที)
1. เข้า github.com ด้วยบัญชีที่เข้า repo Photobooth ได้ → คลิกรูปโปรไฟล์มุมขวาบน → **Settings**
2. เมนูซ้ายล่างสุด → **Developer settings** → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**
3. กรอก:
   - **Token name:** `cloud-shell-photobooth`
   - **Expiration:** 30 days (หรือตามที่ต้องการ)
   - **Resource owner:** บัญชีหรือ organization ที่เป็นเจ้าของ repo (ตอนนี้คือ `gorawit-ui`)
   - **Repository access:** **Only select repositories** → เลือก `Photobooth`
   - **Permissions → Repository permissions → Contents:** **Read-only** (Metadata จะเป็น Read-only ให้เอง)
4. กด **Generate token** → **copy token ทันที** (ขึ้นต้นด้วย `github_pat_…` และจะเห็นได้ครั้งเดียว)
   - ถ้า repo อยู่ใน organization แล้ว อาจต้องรอ admin ของ organization อนุมัติ token ก่อนใช้ได้

### 2.2 clone ใน Cloud Shell
```bash
git clone -b claude/magical-photo-booth-eefh90 https://github.com/gorawit-ui/Photobooth.git
```
Cloud Shell จะถาม 2 ครั้ง
| คำถาม | ใส่อะไร |
|---|---|
| `Username for 'https://github.com':` | **ชื่อผู้ใช้ GitHub** ของคนที่สร้าง token (ไม่ใช่อีเมล) แล้วกด Enter |
| `Password for 'https://…@github.com':` | **วาง token** (`github_pat_…`) **ไม่ใช่รหัสผ่าน GitHub** แล้วกด Enter |

- ตอนวาง token **จะไม่มีตัวอักษรขึ้นบนจอเลย** ซึ่งเป็นเรื่องปกติ วางครั้งเดียวด้วย `Ctrl+V` (Mac ใช้ `Cmd+V`) หรือคลิกขวา → Paste แล้วกด Enter
- สำเร็จจะขึ้น `Receiving objects: 100% … done.` จากนั้นพิมพ์
  ```bash
  cd Photobooth
  ```

| ถ้าขึ้น | แปลว่า / แก้ |
|---|---|
| `Authentication failed` / `Invalid username or token` | ใส่รหัสผ่านแทน token หรือ token หมดอายุ ให้สร้างใหม่ตาม 2.1 |
| `Repository not found` | token ไม่ได้เลือก repo นี้ หรือชื่อ repo / owner ใน URL ผิด |
| `Write access to repository not granted` / `403` | ใช้ได้แค่การ clone อยู่แล้ว ถ้าขึ้นตอน clone ให้เช็กว่า token ได้สิทธิ์ Contents: Read-only |

**ไม่ต้องใส่ token ซ้ำทุกครั้ง (ไม่บังคับ):** ให้ Cloud Shell จำไว้ 1 วัน
```bash
git config --global credential.helper 'cache --timeout=86400'
```
ไม่แนะนำ `credential.helper store` เพราะจะเก็บ token เป็นข้อความธรรมดาในเครื่อง

### ถ้าย้าย repo ไป organization ภายหลัง (เช่น `tdfb-th`)
- GitHub ส่งต่อ URL เก่าไปที่ใหม่ให้อัตโนมัติ คำสั่งเดิมยังใช้ได้ แต่ควรเปลี่ยนให้ตรง:
  ```bash
  cd ~/Photobooth && git remote set-url origin https://github.com/tdfb-th/Photobooth.git
  ```
- **token เดิมจะเข้า repo ที่ย้ายแล้วไม่ได้** ต้องสร้าง token ใหม่โดยเลือก Resource owner เป็น organization
- ต้องต่อ Vercel ใหม่ (ถ้ายังใช้) ส่วน Cloud Run ไม่กระทบ เพราะไม่ได้ผูกกับ GitHub

## ขั้นที่ 3: Deploy เว็บครั้งแรก (คำสั่งเดียว)
```bash
bash deploy/gcp-deploy.sh
```
สคริปต์ทำให้ครบในครั้งเดียว:
1. เปิด API ทั้ง 4 ตัว
2. ให้สิทธิ์ build แก่บัญชีระบบของ project
3. สร้างที่เก็บ image (`photobooth`)
4. build เว็บด้วย Cloud Build
5. deploy ไป Cloud Run ชื่อ `tdfb-photobooth` ที่สิงคโปร์

ครั้งแรกใช้เวลาประมาณ 5–8 นาที จบแล้วจะพิมพ์ลิงก์ เช่น
```
✅ เว็บพร้อมแล้ว: https://tdfb-photobooth-xxxxxxxx-as.a.run.app
```
เปิดลิงก์บนคอมและมือถือ ต้องเห็นหน้าแรกของ Photobooth รอบนี้**ยังไม่มี login**

## ขั้นที่ 4: สร้าง Slack app (ทำในเว็บ Slack ประมาณ 5 นาที)
ต้องเป็น admin ของ Slack workspace หรือขอให้ admin อนุมัติ app
1. เข้า https://api.slack.com/apps → **Create New App** → **From scratch**
   - App Name: `TDFB Photo Booth`
   - Workspace: เลือก workspace ของบริษัท → **Create App**
2. เมนูซ้าย **OAuth & Permissions**
   - หัวข้อ **Redirect URLs** → **Add New Redirect URL** → ใส่ลิงก์จากขั้นที่ 3 ต่อท้ายด้วย `/oauth2/callback`
     ```
     https://tdfb-photobooth-xxxxxxxx-as.a.run.app/oauth2/callback
     ```
     → **Add** → **Save URLs**
   - หัวข้อ **Scopes → User Token Scopes** → **Add an OAuth Scope** เพิ่ม 3 ตัว: `openid`, `email`, `profile`
3. เมนูซ้าย **Basic Information** → หัวข้อ **App Credentials** จดค่าไว้:
   - **Client ID**
   - **Client Secret** (กด Show)

   **ห้ามส่ง Client Secret ในแชต, Slack หรือ commit ลง GitHub**
4. ถ้า workspace ตั้งให้ต้องอนุมัติ app ให้กด **Request to Install** หรือแจ้ง admin

## ขั้นที่ 5: เปิด Login with Slack (คำสั่งเดียว)
```bash
bash deploy/gcp-slack-login.sh
```
สคริปต์จะ:
1. แสดง Redirect URL ให้ตรวจว่าตรงกับขั้นที่ 4
2. ถาม 3 อย่าง:
   - **Slack Client ID**
   - **Slack Client Secret** (พิมพ์แล้วไม่แสดงบนจอ)
   - **อีเมลโดเมนที่อนุญาต** (ค่าเริ่มต้น `tdfb.co`)
3. เก็บค่าลับไว้ใน **Secret Manager** และให้สิทธิ์ Cloud Run อ่านได้
4. build และ deploy ใหม่แบบมี Login with Slack

**ผลที่ได้**
| ใคร | เปิดอะไร | เห็นอะไร |
|---|---|---|
| ทีมงาน / เครื่องตู้ | ลิงก์เว็บ | หน้า Slack ให้กด Allow ครั้งเดียว แล้วเข้าตู้ได้ จำไว้ 7 วัน |
| คนนอก / อีเมลไม่ใช่ `@tdfb.co` | ลิงก์เว็บ | ถูกปฏิเสธ (403) |
| น้อง ๆ ที่สแกน QR | `…/photo.html?p=…` | หน้ารับรูปทันที **ไม่ต้อง login** |

**ปิด Login with Slack** (กลับเป็นเว็บเปิดสาธารณะ):
```bash
bash deploy/gcp-slack-login.sh --off
```

## ขั้นที่ 6: Drive + QR
URL ของ Apps Script อยู่ในไฟล์ `.env.production` ของโปรเจกต์ build ทุกครั้งจะใส่ให้อัตโนมัติ (ดู `drive/README.md` หัวข้อ "ใส่ URL ในเว็บ")
- **ทดสอบ:** ถ่าย 1 รอบบนเว็บ Cloud Run → กดยืนยัน → สแกน QR ด้วยมือถือที่ไม่ได้ login อะไร → ต้องเห็นรูปและโหลดได้
- รูปจะเข้าโฟลเดอร์ Drive ของงาน แยกโฟลเดอร์ย่อยตามวันที่

## อัปเดตเว็บครั้งต่อไป
```bash
cd ~/Photobooth && git pull && bash deploy/gcp-deploy.sh
```
ถ้าเปิด Login with Slack ไว้ สคริปต์จะคงไว้ให้เอง ทุกรอบที่รันจะได้ revision ใหม่ ถ้าต้องย้อนกลับ ไปที่ Console → Cloud Run → `tdfb-photobooth` → Revisions → เลือก revision เก่า → Manage traffic

## ใช้โดเมนบริษัท (ไม่บังคับ)
```bash
gcloud beta run domain-mappings create --service tdfb-photobooth --domain booth.tdfb.co --region asia-southeast1
```
1. ทำตาม DNS record ที่คำสั่งแสดง
2. รอใบรับรอง HTTPS ประมาณ 15–60 นาที
3. **ต้องเพิ่ม Redirect URL ใหม่** `https://booth.tdfb.co/oauth2/callback` ใน Slack app แล้วรัน `bash deploy/gcp-deploy.sh` อีกครั้ง
   - Cloud Run บางภูมิภาคไม่รองรับ domain mapping ถ้าคำสั่งไม่ผ่าน ให้ใช้ Load Balancer หรือ Firebase Hosting แทน

## แก้ปัญหา
| อาการ | สาเหตุ / วิธีแก้ |
|---|---|
| เปิดเว็บแล้ว **403 Forbidden** (ก่อนเห็นหน้า Slack) | องค์กรห้ามเปิด public (Domain restricted sharing) ให้ admin องค์กรยกเว้นให้ project นี้ใช้ `allUsers` กับ Cloud Run ได้ แล้วรัน deploy ใหม่ |
| build ล้มเหลวเรื่อง **permission** | ให้ Owner ของ project รัน `bash deploy/gcp-deploy.sh` 1 ครั้ง (สคริปต์จะให้สิทธิ์ build อัตโนมัติ) |
| Slack ขึ้น **redirect_uri did not match** | Redirect URL ใน Slack app ไม่ตรงกับลิงก์เว็บ (ต้องมี `/oauth2/callback` และตรงทุกตัวอักษร) |
| Login แล้วขึ้น **403 Forbidden** จาก oauth2-proxy | อีเมล Slack ไม่ใช่โดเมนที่อนุญาต รัน `bash deploy/gcp-slack-login.sh` ใหม่แล้วแก้โดเมน (ใส่ `*` = ทุกคนใน workspace) |
| Slack ขึ้นว่า app ต้องได้รับอนุมัติ | ให้ admin ของ Slack อนุมัติ app ใน workspace |
| ขึ้น **500** หลังเปิด Slack login | ดู log: `gcloud run services logs read tdfb-photobooth --region asia-southeast1 --limit 50` |
| QR สแกนแล้วเปิดรูปไม่ได้ | บัญชี Google ที่สร้าง Apps Script ห้ามแชร์ออกนอกองค์กร ดู `drive/README.md` หัวข้อสิทธิ์ |

## ค่าใช้จ่ายโดยประมาณ
Cloud Run ตั้งให้ปิดเครื่องเองเมื่อไม่มีคนใช้ (min instances = 0) สำหรับงานนี้น่าจะอยู่ใน free tier หรือหลักสิบบาทต่อเดือน Artifact Registry และ Secret Manager ใช้น้อยมาก

## สถานะการทดสอบ
- **ทดสอบแล้ว:**
  - เว็บ build ผ่าน และได้ไฟล์ `photo.html`
  - ลิงก์ QR ชี้ไปที่ `/photo.html`
  - `/photo.html` ใช้เปิดหน้าตู้แทนไม่ได้
  - สคริปต์ผ่านการตรวจ syntax
- **ยังไม่ได้ทดสอบกับ Google Cloud จริง:**
  - Docker image (เครื่องพัฒนาไม่มี Docker daemon)
  - oauth2-proxy กับ Slack จริง
  - การรันสคริปต์ใน Cloud Shell

  รอบแรกให้ดู log ใน Cloud Shell ถ้ามีข้อความ error ส่งมาได้เลย
