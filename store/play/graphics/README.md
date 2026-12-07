# Graphics specs (Google Play)

| Asset | Required size | File in this folder |
|---|---|---|
| High-res icon | 512 × 512 PNG (32-bit) | `app-icon-1024.jpg` — **resize/export to 512 PNG before upload** |
| Feature graphic | 1024 × 500 PNG/JPEG | `feature-graphic.jpg` — **crop/export to exactly 1024×500** |
| Phone screenshots | 16:9 or 9:16, min 320px, max 3840px | See `../screenshots/` |

Play Console rejects wrong dimensions. Use any image tool:

```bash
# Example with ImageMagick (if installed)
magick app-icon-1024.jpg -resize 512x512 app-icon-512.png
magick feature-graphic.jpg -resize 1024x500! feature-graphic-1024x500.jpg
```

Brand colors: background `#0A0A0A`, accent lime `#C6FF3D`, cream `#F4F4EE`.
