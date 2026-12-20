# BOT MIA

Bot WhatsApp berbasis Node.js ESM, Baileys, dan Google Gemini. Mia adalah persona virtual fiksi; bot tidak mengaku sebagai manusia sungguhan.

## Prasyarat

- Node.js 18 atau lebih baru
- npm
- Python 3 dan pip
- FFmpeg
- Koneksi internet
- API key Gemini dari https://aistudio.google.com/apikey

## Instalasi

```bash
npm install
python -m pip install edge-tts
```

Pastikan FFmpeg sudah terpasang dan tersedia di PATH:

```bash
ffmpeg -version
```

## Konfigurasi API key

Linux / macOS / Termux:

```bash
cp .env.example .env
```

Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

Edit `.env` dan isi `GEMINI_API_KEY` dengan API key milikmu. Jangan membagikan file `.env`.

## Menjalankan

```bash
npm start
```

Saat QR muncul, buka WhatsApp > Perangkat tertaut > Tautkan perangkat, lalu scan QR dari terminal. Setelah tersambung, uji dengan mengirim pesan dari akun WhatsApp lain.

## Fitur

- Chat Gemini dengan persona Mia.
- DM saja; grup dan pesan dari bot sendiri dilewati.
- Riwayat percakapan per JID, maksimal 40 entri (20 pasang).
- Indikator sedang mengetik dan jeda balasan acak.
- Peluang 35% mengirim voice note untuk balasan 4–30 kata.
- Edge TTS ke MP3, lalu FFmpeg mengubahnya menjadi OGG Opus.
- Jika pembuatan voice note gagal, bot mengirim teks.
- Percobaan sambung ulang otomatis kecuali sesi logout.

## Catatan keamanan dan kompatibilitas

- Folder `auth_info` berisi kredensial sesi WhatsApp. Jangan dibagikan atau dimasukkan ke ZIP.
- Hapus `auth_info` hanya jika memang ingin menautkan ulang perangkat.
- Baileys adalah library tidak resmi dan kompatibilitas WhatsApp dapat berubah.
- Ketersediaan model `gemini-1.5-flash` bergantung pada layanan Gemini. Jika tidak tersedia, atur `GEMINI_MODEL` ke model yang aktif di akunmu.
- Edge TTS membutuhkan internet.
- Gunakan bot secara wajar; jangan mengirim spam atau pesan tanpa persetujuan penerima.
