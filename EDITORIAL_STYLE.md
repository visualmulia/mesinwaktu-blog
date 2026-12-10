# Panduan Gaya Penulisan Editorial — MesinWaktu (mesinwaktu.web.id)

Dokumen ini menjadi standar wajib untuk setiap artikel baru di `mesinwaktu-blog` (artikel acuan: `src/content/blog/cara-hemat-biaya-langganan-ai-tanpa-fomo.md`).

**Posisi Brand:** *"Teman belajar AI untuk sehari-hari."* — ramah pemula dan segala usia (pelajar, karyawan, pelaku UMKM, hingga orang tua yang baru mulai kenal AI), tanpa jargon yang bikin minder.

## 1. Nada & Gaya Bahasa (Humanis, Tidak Robotik/Textbook)
- **Mengalir seperti ngobrol dengan teman sabar yang melek teknologi:** Gunakan sapaan akrab namun tetap rapi dan tepercaya (*"kamu" / "kita"* bila bercerita, kalimat aktif, ritme pendek-panjang yang enak dibaca).
- **Wajib "Kamus Bahasa Manusia" untuk Istilah Asing:** Setiap kali muncul istilah teknis (*token, API, context window, MCP, prompt chaining, open-source, kredit*), langsung jelaskan dengan 1 kalimat analogi sederhana di sampingnya agar pembaca non-IT langsung paham tanpa buka kamus.
- **Hindari template kaku ala makalah atau robot SEO:**
  - **JANGAN** pakai label berulang seperti `## Jawaban Singkat:`, `**Masalah yang diselesaikan:**`, `**Cara kerjanya:**`, atau penutup klise `## Kesimpulan` yang berbunyi *"Dengan memanfaatkan tools ini, Anda dapat meningkatkan produktivitas..."*.
  - Gunakan subjudul naratif seperti artikel majalah (*"Jebakan Langganan Bulanan..."*, *"Cara Kita Ngobrol di Satu Tab Panjang..."*, *"Jadi, Masih Perlu Langganan Berapa Banyak?"*).
- **Pembukaan berbasis pengalaman nyata (Storytelling Hook):** Mulai dari situasi nyata sehari-hari yang dekat dengan pembaca Indonesia lintas usia (bukan kalimat teori abstrak).

## 2. Alur Riset, Sumber & Cek Fakta ("Jujur Soal Biaya & Privasi")
- **Sumber tren:** Pantau newsletter/blog luar (misal `feedough.co` via RSS `https://rss.beehiiv.com/feeds/nKwDIl5kTE.xml`), changelog resmi provider AI (OpenAI, Anthropic, Google, DeepSeek), dan komunitas teknis.
- **Dilarang terjemahan mentah kata per kata:** Sarikan inti masalah dan temuannya, lalu tulis ulang secara orisinal dengan konteks Indonesia (perkiraan Rupiah, contoh kerja kantor, jualan UMKM, belajar, atau urusan harian).
- **Wajib cek fakta primer & jujur soal batas gratis:** Verifikasi batas paket gratis vs berbayar, harga terbaru, watermark, serta pastikan tautan repositori/situs rujukan aktif. Ingatkan privasi data jika membahas upload dokumen kerja/pribadi.

## 3. Struktur SEO, Sitemap & Internal Linking
- Setiap artikel baru **wajib** menyertakan **2 hingga 4 internal link** (`/blog/<slug>`) yang menyatu alami di tengah paragraf (bukan kotak *"Baca juga:"* yang kaku).
- Tambahkan slug artikel baru ke kategori yang tepat di `src/pages/sitemap.astro` agar masuk **Daftar Isi** situs.
- Pastikan artikel memakai minimal 2–4 heading `##` agar kotak **Daftar Isi Artikel (TOC)** di `[slug].astro` otomatis terisi.
- Author default artikel editorial baru: `"Tim Redaksi MesinWaktu"`.
