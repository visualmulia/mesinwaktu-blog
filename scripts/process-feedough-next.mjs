import fs from 'node:fs/promises';
import path from 'node:path';
import { syncFeedoughQueue } from './sync-feedough.mjs';

const ROOT = process.cwd();
const BLOG_DIR = path.join(ROOT, 'src', 'content', 'blog');
const QUEUE_FILE = path.join(ROOT, 'data', 'feedough-queue.json');
const STYLE_FILE = path.join(ROOT, 'EDITORIAL_STYLE.md');

const args = new Set(process.argv.slice(2));
const modeArg = process.argv.find((a) => a.startsWith('--mode='))?.split('=')[1] || 'scheduled';
const dryRun = args.has('--dry-run');
const noLlm = args.has('--no-llm');

function stripHtmlToStructuredText(html) {
	// Extract main article body roughly while dropping scripts/styles/nav
	let cleaned = html
		.replace(/<script[\s\S]*?<\/script>/gi, '\n')
		.replace(/<style[\s\S]*?<\/style>/gi, '\n')
		.replace(/<nav[\s\S]*?<\/nav>/gi, '\n')
		.replace(/<footer[\s\S]*?<\/footer>/gi, '\n');

	// Collect clean outbound links excluding beehiiv/ad trackers
	const links = [];
	const linkRe = /<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
	for (const m of cleaned.matchAll(linkRe)) {
		const rawUrl = m[1].trim();
		const text = m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
		if (
			rawUrl.startsWith('http') &&
			!rawUrl.includes('beehiiv.com') &&
			!rawUrl.includes('feedough.co') &&
			!rawUrl.includes('atlassian.com') &&
			!rawUrl.includes('{{') &&
			text.length > 1
		) {
			const cleanUrl = rawUrl.split('?utm_')[0].split('&utm_')[0];
			links.push({ text, url: cleanUrl });
		}
	}

	// Preserve headings & list structure cleanly
	cleaned = cleaned
		.replace(/<h([1-4])[^>]*>/gi, '\n## ')
		.replace(/<\/h[1-4]>/gi, '\n')
		.replace(/<li[^>]*>/gi, '\n- ')
		.replace(/<\/(p|div|li|tr|blockquote)>/gi, '\n')
		.replace(/<br\s*\/?>/gi, '\n')
		.replace(/<[^>]+>/g, ' ')
		.replace(/&nbsp;/g, ' ')
		.replace(/&amp;/g, '&')
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'")
		.replace(/&#x27;/g, "'");

	const lines = cleaned
		.split(/\r?\n/)
		.map((l) => l.replace(/\s+/g, ' ').trim())
		.filter((l) => {
			if (!l) return false;
			if (/Powered by beehiiv|Subscribe|Sign in|Share this post|Copy link|AI Enthusiasts by Feedough/i.test(l) && l.length < 70) {
				return false;
			}
			return true;
		});

	return {
		articleText: lines.join('\n').slice(0, 14000),
		sourceLinks: links.slice(0, 20)
	};
}

async function fetchSourcePage(url) {
	// Prefer RSS content:encoded if present in latest RSS, fallback to direct web page HTML
	try {
		const rssRes = await fetch('https://rss.beehiiv.com/feeds/nKwDIl5kTE.xml', {
			headers: { 'User-Agent': 'MesinWaktuBot/1.0 (+https://www.mesinwaktu.web.id)' }
		});
		if (rssRes.ok) {
			const rssXml = await rssRes.text();
			const blocks = rssXml.match(/<item>[\s\S]*?<\/item>/g) || [];
			for (const block of blocks) {
				const lMatch = block.match(/<link>([\s\S]*?)<\/link>/);
				if (lMatch && lMatch[1].replace(/<!\[CDATA\[|\]\]>/g, '').split('?')[0].replace(/\/$/, '') === url) {
					const contentMatch = block.match(/<content:encoded>([\s\S]*?)<\/content:encoded>/);
					if (contentMatch) {
						const rawHtml = contentMatch[1].replace(/^<!\[CDATA\[|\]\]>$/g, '');
						const parsed = stripHtmlToStructuredText(rawHtml);
						if (parsed.articleText.length > 300) return parsed;
					}
				}
			}
		}
	} catch {
		// Fall back to direct page fetch
	}

	const res = await fetch(url, {
		headers: { 'User-Agent': 'Mozilla/5.0 (compatible; MesinWaktuBot/1.0; +https://www.mesinwaktu.web.id)' }
	});
	if (!res.ok) {
		throw new Error(`Failed to fetch source article ${url}: HTTP ${res.status}`);
	}
	const html = await res.text();
	return stripHtmlToStructuredText(html);
}

async function getExistingPostsIndex() {
	const files = (await fs.readdir(BLOG_DIR)).filter((f) => f.endsWith('.md')).sort();
	const index = [];
	for (const file of files) {
		const slug = file.replace(/\.md$/, '');
		const raw = await fs.readFile(path.join(BLOG_DIR, file), 'utf-8');
		const m = raw.match(/^title:\s*["']?(.+?)["']?\s*$/m);
		index.push({ slug, title: m ? m[1].trim() : slug });
	}
	return index;
}

function getWitaIsoTimestamp() {
	const now = new Date();
	const witaMs = now.getTime() + 8 * 60 * 60 * 1000;
	const d = new Date(witaMs);
	const pad = (n) => String(n).padStart(2, '0');
	return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}+08:00`;
}

function sanitizeSlug(raw) {
	return raw
		.toLowerCase()
		.replace(/[^a-z0-9\s-]/g, '')
		.trim()
		.replace(/\s+/g, '-')
		.replace(/-+/g, '-')
		.replace(/^-|-$/g, '')
		.slice(0, 72);
}

function validateAndCleanInternalLinks(markdown, existingIndex, validCategoryIds) {
	const validSlugs = new Set(existingIndex.map((p) => p.slug));
	let cleaned = markdown;

	// Strip broken internal /blog/... links that DeepSeek might misspell
	cleaned = cleaned.replace(/\[([^\]]+)\]\(\/blog\/([^)\s#]+)(#[^)\s]*)?\)/g, (full, anchor, slug) => {
		if (validSlugs.has(slug)) return full;
		return anchor;
	});

	// Ensure at least 2 valid internal links remain
	const present = [...cleaned.matchAll(/\(\/blog\/([^)\s#]+)/g)].map((m) => m[1]);
	if (present.length < 2 && existingIndex.length >= 2) {
		const extras = existingIndex.filter((p) => !present.includes(p.slug)).slice(0, 2 - present.length);
		if (extras.length > 0) {
			const linksLine = extras
				.map((e) => `[${e.title}](/blog/${e.slug})`)
				.join(' dan ');
			cleaned += `\n\nUntuk memperdalam praktik AI harianmu, kamu juga bisa membaca ulasan kami tentang ${linksLine}.\n`;
		}
	}

	// Ensure category fallback safety
	void validCategoryIds;
	return cleaned;
}

async function generateEditorialArticle({ sourceUrl, sourceTitle, articleText, sourceLinks, existingIndex, styleGuide }) {
	const apiKey = process.env.DEEPSEEK_API_KEY;
	if (!apiKey) {
		throw new Error('DEEPSEEK_API_KEY is not set in environment');
	}

	const existingListText = existingIndex
		.map((p) => `- /blog/${p.slug} — "${p.title}"`)
		.join('\n');

	const sourceLinksText = sourceLinks.length
		? sourceLinks.map((l) => `- "${l.text}": ${l.url}`).join('\n')
		: '(Tidak ada tautan eksternal relevan di sumber)';

	const systemPrompt = `Kamu adalah editor senior blog teknologi MesinWaktu (https://www.mesinwaktu.web.id).
Tugasmu: membuat artikel orisinal berbahasa Indonesia berdasarkan topik & temuan dari artikel referensi luar negeri, BUKAN menerjemahkan mentah kata per kata.

ATURAN WAJIB GAYA PENULISAN (WAJIB DIPATUHI):
${styleGuide}

ATURAN TAMBAHAN KETAT:
1. Posisikan MesinWaktu sebagai "Teman belajar AI untuk sehari-hari" — ramah untuk segala usia (pelajar, karyawan non-IT, pemilik UMKM, sampai orang tua). Hindari bahasa eksklusif atau sombong.
2. WAJIB jelaskan setiap istilah teknis yang muncul (misal token, API, context window, MCP, model open-source, prompt chaining) dengan 1 kalimat analogi sederhana di sampingnya agar pemula langsung paham.
3. Jujur soal biaya & privasi: bedakan tegas mana fitur yang benar-benar gratis vs trial/terbatas kredit, beri perkiraan biaya bila relevan, dan ingatkan untuk tidak mengunggah data sensitif/rahasia bila relevan.
4. DILARANG KERAS memakai subheading/label kaku seperti "## Jawaban Singkat:", "**Masalah yang diselesaikan:**", "**Cara kerjanya:**", atau "## Kesimpulan" dengan penutup klise "Dengan memanfaatkan tools ini...".
5. Gunakan 4 sampai 6 subheading H2 (##) bergaya santai dan menggugah rasa ingin tahu, panjang artikel ~700-1.100 kata dengan contoh sederhana yang bisa langsung dicoba hari ini.
6. Sertakan tepat 2 atau 3 internal link ke artikel yang SUDAH ADA di MesinWaktu dari daftar di bawah ini, ditaruh menyatu alami di tengah kalimat (JANGAN mengarang slug yang tidak ada di daftar!).
7. Untuk tautan sumber eksternal di luar blog, HANYA gunakan URL yang tercantum di daftar "Tautan Referensi Terverifikasi" jika memang relevan, atau jangan menaruh URL mentah yang tidak ada di daftar. Jangan menyebut sponsor iklan newsletter (misal iklan Jira/saham IPO di bagian bawah newsletter).
8. Pilih SATU category paling cocok dari: "produktivitas-bisnis", "konten-marketing", "coding-web", "belajar-tools".
9. Jawab HANYA dalam format JSON valid dengan field persis:
{
  "slug": "slug-kebab-case-bahasa-indonesia-pendek",
  "title": "Judul Artikel Bahasa Indonesia yang Menarik & Aktual",
  "description": "Meta description 135-155 karakter yang jelas dan natural.",
  "category": "produktivitas-bisnis | konten-marketing | coding-web | belajar-tools",
  "tags": ["Tag 1", "Tag 2", "Tag 3", "Tag 4"],
  "bodyMarkdown": "Isi lengkap artikel markdown diawali paragraf pembuka (tanpa mengulang # Title dan tanpa frontmatter YAML)."
}`;

	const userPrompt = `SUMBER REFERENSI:
Judul Asli: ${sourceTitle}
URL Sumber: ${sourceUrl}

Tautan Referensi Terverifikasi di Artikel Sumber:
${sourceLinksText}

Ringkasan Konten Sumber:
${articleText}

DAFTAR ARTIKEL MESINWAKTU YANG TERSEDIA UNTUK INTERNAL LINK (WAJIB PILIH 2-3 YANG RELEVAN):
${existingListText}`;

	const res = await fetch('https://api.deepseek.com/chat/completions', {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			Authorization: `Bearer ${apiKey}`
		},
		body: JSON.stringify({
			model: 'deepseek-chat',
			temperature: 0.7,
			response_format: { type: 'json_object' },
			messages: [
				{ role: 'system', content: systemPrompt },
				{ role: 'user', content: userPrompt }
			]
		})
	});

	if (!res.ok) {
		const errBody = await res.text();
		throw new Error(`DeepSeek API error ${res.status}: ${errBody}`);
	}

	const data = await res.json();
	const content = data?.choices?.[0]?.message?.content;
	if (!content) {
		throw new Error('DeepSeek returned empty content');
	}

	return JSON.parse(content);
}

async function setGithubOutput(key, value) {
	const outPath = process.env.GITHUB_OUTPUT;
	if (!outPath) return;
	await fs.appendFile(outPath, `${key}=${String(value).replace(/\r?\n/g, ' ')}\n`, 'utf-8');
}

async function run() {
	const { queue, newCount } = await syncFeedoughQueue({ quiet: false });

	const pendingMonitor = queue.items.filter((it) => it.status === 'pending' && it.isPostBootstrapNew);
	const pendingBacklog = queue.items.filter((it) => it.status === 'pending' && !it.isPostBootstrapNew);

	let targetItem = null;
	if (modeArg === 'monitor') {
		// In monitor mode: only publish right away once all backlog items are done AND a new article appeared!
		if (pendingBacklog.length === 0 && pendingMonitor.length > 0) {
			targetItem = pendingMonitor[0];
			console.log(`[Monitor Mode] Backlog finished & ${pendingMonitor.length} new Feedough article(s) found. Publishing immediately!`);
		} else {
			console.log(
				`[Monitor Mode] Synced (${newCount} new). Backlog remaining: ${pendingBacklog.length}, queued new posts: ${pendingMonitor.length}. Waiting for scheduled 3x/week slot.`
			);
			await setGithubOutput('published_slug', '');
			await setGithubOutput('remaining_count', queue.stats.pendingTotal);
			return;
		}
	} else {
		// Scheduled 3x/week mode: prioritize freshly released Feedough articles first, then next pending backlog item
		targetItem = pendingMonitor[0] || pendingBacklog[0] || null;
	}

	if (!targetItem) {
		console.log('[Feedough Auto-Publisher] No pending articles left in queue.');
		await setGithubOutput('published_slug', '');
		await setGithubOutput('remaining_count', 0);
		return;
	}

	console.log(`[Target Selected] "${targetItem.sourceTitle}" (${targetItem.url})`);

	const [extracted, existingIndex, styleGuide] = await Promise.all([
		fetchSourcePage(targetItem.url),
		getExistingPostsIndex(),
		fs.readFile(STYLE_FILE, 'utf-8')
	]);

	console.log(`[Fetched Source] textLen=${extracted.articleText.length}, links=${extracted.sourceLinks.length}`);

	if (noLlm) {
		console.log('[Dry-Run --no-llm] Skipping DeepSeek API call. Source parsed successfully.');
		return;
	}

	const generated = await generateEditorialArticle({
		sourceUrl: targetItem.url,
		sourceTitle: targetItem.sourceTitle,
		articleText: extracted.articleText,
		sourceLinks: extracted.sourceLinks,
		existingIndex,
		styleGuide
	});

	const existingSlugSet = new Set(existingIndex.map((p) => p.slug));
	let finalSlug = sanitizeSlug(generated.slug || generated.title || 'artikel-ai-terbaru');
	if (!finalSlug) finalSlug = `artikel-ai-${Date.now()}`;
	if (existingSlugSet.has(finalSlug)) {
		finalSlug = `${finalSlug}-2026`;
	}

	const validCategoryIds = new Set(['produktivitas-bisnis', 'konten-marketing', 'coding-web', 'belajar-tools']);
	const finalCategory = validCategoryIds.has(generated.category) ? generated.category : 'produktivitas-bisnis';
	const cleanBody = validateAndCleanInternalLinks(generated.bodyMarkdown || '', existingIndex, validCategoryIds).trim();

	if (cleanBody.length < 800 || (cleanBody.match(/^## /gm) || []).length < 2) {
		throw new Error(`Generated article failed quality check (length=${cleanBody.length})`);
	}

	const tags = Array.isArray(generated.tags) && generated.tags.length > 0 ? generated.tags.slice(0, 5) : ['AI Tools', 'Produktivitas AI'];
	const yamlTitle = String(generated.title || targetItem.sourceTitle).replace(/"/g, '\\"');
	const yamlDesc = String(generated.description || '').replace(/"/g, '\\"');
	const tagLines = tags.map((t) => `  - "${String(t).replace(/"/g, '\\"')}"`).join('\n');

	const finalMarkdown = `---
title: "${yamlTitle}"
date: "${getWitaIsoTimestamp()}"
author: "Tim Redaksi MesinWaktu"
featured_image: ""
category: "${finalCategory}"
tags:
${tagLines}
description: "${yamlDesc}"
---

${cleanBody}
`;

	if (dryRun) {
		console.log('=== DRY RUN PREVIEW ===');
		console.log(`Slug: ${finalSlug}`);
		console.log(`Title: ${generated.title}`);
		console.log(`Category: ${finalCategory}`);
		console.log(`Preview:\n${finalMarkdown.slice(0, 700)}...`);
		return;
	}

	const outFile = path.join(BLOG_DIR, `${finalSlug}.md`);
	await fs.writeFile(outFile, finalMarkdown, 'utf-8');

	targetItem.status = 'published';
	targetItem.publishedSlug = finalSlug;
	targetItem.publishedTitle = generated.title;
	targetItem.publishedAt = new Date().toISOString();

	queue.stats = {
		total: queue.items.length,
		published: queue.items.filter((it) => it.status === 'published').length,
		pendingTotal: queue.items.filter((it) => it.status === 'pending').length,
		pendingBacklog: queue.items.filter((it) => it.status === 'pending' && !it.isPostBootstrapNew).length,
		pendingNewMonitor: queue.items.filter((it) => it.status === 'pending' && it.isPostBootstrapNew).length
	};

	await fs.writeFile(QUEUE_FILE, JSON.stringify(queue, null, 2) + '\n', 'utf-8');

	console.log(`[Published] ${outFile} (remaining pending: ${queue.stats.pendingTotal})`);
	await setGithubOutput('published_slug', finalSlug);
	await setGithubOutput('published_title', generated.title);
	await setGithubOutput('remaining_count', queue.stats.pendingTotal);
}

run().catch((err) => {
	console.error('[Process Feedough Error]', err);
	process.exit(1);
});
