# Multi-TV Slideshow Studio

Manage **10+ independent TV screens** from one secure **`/admin`** panel. Upload **JPG / PNG / WebP photos**, send **animated GIFs**, and write **custom text** separately for TV 1, TV 2, ..., TV 10 — with no Studio/Admin button visible on the TV screens.

## Routes
- **Admin Panel:** `/admin` (manage all 10 TVs, upload JPGs/GIFs, write text, set PIN, privacy lock, backup/restore)
- **TV Screens (1–10):** `/tv/1`, `/tv/2`, ..., `/tv/10` (clean continuous slideshow display with no Studio/Admin button)
- **Default Screen (`/`):** Shows TV 1 display

## How to Run Locally
```bash
npm install
npm start
```
Open `/admin` in your browser to manage TVs, and open `/tv/1` .. `/tv/10` on each TV screen.
