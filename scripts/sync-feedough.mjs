import fs from 'node:fs/promises';
import path from 'node:path';

const ROOT = process.cwd();
const QUEUE_FILE = path.join(ROOT, 'data', 'feedough-queue.json');
const RSS_URL = 'https://rss.beehiiv.com/feeds/nKwDIl5kTE.xml';
const SITEMAP_URL = 'https://feedough.co/sitemap.xml';

const ALREADY_PUBLISHED_SEED = {
	'https://feedough.co/p/underrated-claude-tools-how-i-use-them-to-save-hours':
		'tools-claude-underrated-skill-mcp-untuk-otomatisasi-kerja',
	'https://feedough.co/p/read-this-before-you-spend-another-dollar-on-ai':
		'cara-hemat-biaya-langganan-ai-tanpa-fomo'
};

function decodeXml(str) {
	return str
		.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
		.replace(/&amp;/g, '&')
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'")
		.trim();
}

function titleFromSlugUrl(url) {
	const slug = url.split('/p/')[1] || url;
	return slug
		.replace(/-/g, ' ')
		.replace(/\b\w/g, (c) => c.toUpperCase());
}

async function fetchText(url) {
	const res = await fetch(url, {
		headers: { 'User-Agent': 'MesinWaktuBot/1.0 (+https://www.mesinwaktu.web.id)' }
	});
	if (!res.ok) {
		throw new Error(`HTTP ${res.status} fetching ${url}`);
	}
	return res.text();
}

function parseRssItems(xml) {
	const items = new Map();
	const itemBlocks = xml.match(/<item>[\s\S]*?<\/item>/g) || [];
	for (const block of itemBlocks) {
		const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/);
		const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/);
		const pubMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/);
		if (!linkMatch) continue;
		const url = decodeXml(linkMatch[1]).split('?')[0].replace(/\/$/, '');
		items.set(url, {
			title: titleMatch ? decodeXml(titleMatch[1]) : titleFromSlugUrl(url),
			pubDate: pubMatch ? decodeXml(pubMatch[1]) : null
		});
	}
	return items;
}

function parseSitemapUrls(xml) {
	const urls = [];
	const matches = xml.matchAll(/<loc>(https:\/\/feedough\.co\/p\/[^<]+)<\/loc>/g);
	for (const m of matches) {
		const clean = m[1].trim().split('?')[0].replace(/\/$/, '');
		if (!urls.includes(clean)) urls.push(clean);
	}
	return urls;
}

export async function syncFeedoughQueue({ quiet = false } = {}) {
	await fs.mkdir(path.dirname(QUEUE_FILE), { recursive: true });

	let existing = { items: [], lastSyncedAt: null };
	try {
		const raw = await fs.readFile(QUEUE_FILE, 'utf-8');
		existing = JSON.parse(raw);
	} catch {
		// Initial creation
	}

	const isInitialBootstrap = existing.items.length === 0;
	const byUrl = new Map(existing.items.map((it) => [it.url, it]));

	const [rssXml, sitemapXml] = await Promise.all([
		fetchText(RSS_URL),
		fetchText(SITEMAP_URL)
	]);

	const rssMap = parseRssItems(rssXml);
	const sitemapUrls = parseSitemapUrls(sitemapXml);

	// Merge both RSS & Sitemap URLs preserving freshest order
	const discoveredUrls = [];
	for (const url of rssMap.keys()) {
		if (!discoveredUrls.includes(url)) discoveredUrls.push(url);
	}
	for (const url of sitemapUrls) {
		if (!discoveredUrls.includes(url)) discoveredUrls.push(url);
	}

	let newCount = 0;
	const newItemsToPrepend = [];
	const nowIso = new Date().toISOString();

	for (const url of discoveredUrls) {
		const rssMeta = rssMap.get(url);
		if (byUrl.has(url)) {
			const cur = byUrl.get(url);
			if (rssMeta?.title && (!cur.sourceTitle || cur.sourceTitle === titleFromSlugUrl(url))) {
				cur.sourceTitle = rssMeta.title;
			}
			if (rssMeta?.pubDate && !cur.sourcePubDate) {
				cur.sourcePubDate = rssMeta.pubDate;
			}
			continue;
		}

		const seededSlug = ALREADY_PUBLISHED_SEED[url] || null;
		const item = {
			url,
			sourceTitle: rssMeta?.title || titleFromSlugUrl(url),
			sourcePubDate: rssMeta?.pubDate || null,
			discoveredAt: nowIso,
			isPostBootstrapNew: !isInitialBootstrap,
			status: seededSlug ? 'published' : 'pending',
			publishedSlug: seededSlug,
			publishedAt: seededSlug ? nowIso : null
		};

		newCount += 1;
		if (isInitialBootstrap) {
			existing.items.push(item);
		} else {
			newItemsToPrepend.push(item);
		}
		byUrl.set(url, item);
	}

	if (newItemsToPrepend.length > 0) {
		existing.items = [...newItemsToPrepend, ...existing.items];
	}

	existing.lastSyncedAt = nowIso;
	existing.rssUrl = RSS_URL;
	existing.sitemapUrl = SITEMAP_URL;

	const backlogPending = existing.items.filter(
		(it) => it.status === 'pending' && !it.isPostBootstrapNew
	).length;
	const newMonitorPending = existing.items.filter(
		(it) => it.status === 'pending' && it.isPostBootstrapNew
	).length;

	existing.stats = {
		total: existing.items.length,
		published: existing.items.filter((it) => it.status === 'published').length,
		pendingTotal: existing.items.filter((it) => it.status === 'pending').length,
		pendingBacklog: backlogPending,
		pendingNewMonitor: newMonitorPending
	};

	await fs.writeFile(QUEUE_FILE, JSON.stringify(existing, null, 2) + '\n', 'utf-8');

	if (!quiet) {
		console.log(
			`[Feedough Sync] total=${existing.stats.total}, published=${existing.stats.published}, pending=${existing.stats.pendingTotal} (new=${newCount})`
		);
	}

	return { queue: existing, newCount };
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('sync-feedough.mjs')) {
	syncFeedoughQueue().catch((err) => {
		console.error('[Feedough Sync Error]', err);
		process.exit(1);
	});
}
