# TV Slideshow Studio

Upload **JPG / PNG / WebP photos**, send **animated GIFs**, write **custom text** (on photos/GIFs or as standalone text slides), and run a **continuous fullscreen TV slideshow** with live updates.

## Features
- **Upload Photos & GIFs**: Drag & drop or select single/multiple JPG, PNG, GIF, and WebP files.
- **Send by URL**: Paste a direct GIF or JPG/PNG URL to add it to the slideshow.
- **Write Text**: Add custom text overlays on any photo or GIF (choose position, size, color, and backdrop style), or create dedicated gradient **Text Slides**.
- **Continuous TV Slideshow (`/tv`)**: Infinite auto-playing loop with Smooth Fade, Slide, or Zoom (Ken Burns) transitions, optional clock, progress bar, and keyboard/touch controls.
- **Live Sync Across Devices**: Open `/` on your phone/laptop and `/tv` on your TV or monitor on the same Wi-Fi — new photos, GIFs, and text appear live without refreshing.

## How to Run
```bash
npm install
npm start
```

Then open in your browser:
- **Studio (Upload / Send / Edit Text):** `http://localhost:3000`
- **TV Slideshow (Continuous Fullscreen Display):** `http://localhost:3000/tv`
