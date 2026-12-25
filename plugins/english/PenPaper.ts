import { Plugin } from '@/types/plugin';
import { fetchApi } from '@libs/fetch';
import { load as parseHTML } from 'cheerio';

class PenAndPaperTranslations implements Plugin.PluginBase {
  id = 'penpaper';
  name = 'Pen and Paper Translations';
  site = 'https://penandpapertranslations.com';
  version = '1.1.1';
  icon = 'src/en/penpaper/icon.png';

  cleanCover(src?: string): string | undefined {
    if (!src) return undefined;
    return src
      .replace('i0.wp.com/', '')
      .replace(/^http:/, 'https:')
      .split('?')[0];
  }

  novelPath(href: string | undefined): string | undefined {
    if (!href) return undefined;
    const path = href.replace(this.site, '');
    return path.startsWith('/') ? path : `/${path}`;
  }

  async popularNovels(pageNo: number): Promise<Plugin.NovelItem[]> {
    if (pageNo > 1) return [];

    // Try standard WordPress core sitemap first, fallback to Yoast/RankMath page-sitemap.xml
    let xml = await fetchApi(`${this.site}/wp-sitemap-posts-page-1.xml`).then(
      res => res.text(),
    );
    if (!xml.includes('<urlset')) {
      xml = await fetchApi(`${this.site}/page-sitemap.xml`).then(res =>
        res.text(),
      );
    }

    const $ = parseHTML(xml, { xmlMode: true });
    const novels: Plugin.NovelItem[] = [];
    const seen = new Set<string>();

    const nonNovelWords = [
      'about',
      'contact',
      'dmca',
      'schedule',
      'ongoing',
      'completed',
      'dropped',
      'translations',
      'sample-page',
    ];

    $('url > loc').each((_, el) => {
      const path = this.novelPath($(el).text().trim());
      if (!path || path === '/' || seen.has(path)) return;

      const cleanSlug = path.replace(/^\/|\/$/g, '');
      if (!cleanSlug || cleanSlug.includes('/')) return;

      const words = cleanSlug.split('-');
      // Skip single-word category/info slugs (e.g., /bl/, /ongoing/, /dropped/, /about/)
      if (words.length < 2) return;
      // Skip 2-word utility slugs (e.g., /contact-me/, /ongoing-translations/)
      if (words.length === 2 && words.some(w => nonNovelWords.includes(w))) {
        return;
      }

      seen.add(path);
      const name = words
        .map(w => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');

      novels.push({ name, path });
    });

    return novels;
  }

  async searchNovels(searchTerm: string, pageNo: number): Promise<Plugin.NovelItem[]> {
    if (pageNo > 1) return [];
    const query = searchTerm.toLowerCase();
    return (await this.popularNovels(1)).filter(novel =>
      novel.name.toLowerCase().includes(query),
    );
  }

  async parseNovel(novelPath: string): Promise<Plugin.SourceNovel> {
    const body = await fetchApi(this.site + novelPath).then(res => res.text());
    const loadedCheerio = parseHTML(body);

    const novel: Plugin.SourceNovel = {
      path: novelPath,
      name: loadedCheerio('div.wp-block-group h2').first().text().trim(),
      author: 'Unknown',
    };

    novel.cover = this.cleanCover(
      loadedCheerio('figure.wp-block-post-featured-image img').first().attr('src'),
    );

    const descriptionLabel = loadedCheerio('div.entry-content p').first();
    if (descriptionLabel.length) {
      const summary = descriptionLabel
        .nextUntil('.lcp_catlist')
        .map((_, element) => {
          const paragraph = loadedCheerio(element);
          paragraph.find('br').replaceWith('\n');
          return paragraph.text().trim();
        })
        .get()
        .filter(Boolean)
        .join('\n\n');
      if (summary) novel.summary = summary;
    }

    const chapters: Plugin.ChapterItem[] = [];
    loadedCheerio('.lcp_catlist li a').each((_, element) => {
      const path = this.novelPath(loadedCheerio(element).attr('href'));
      if (!path) return;
      chapters.push({
        name: loadedCheerio(element).text().trim(),
        path,
      });
    });
    novel.chapters = chapters;

    return novel;
  }

  async parseChapter(chapterPath: string): Promise<string> {
    const body = await fetchApi(this.site + chapterPath).then(res =>
      res.text(),
    );
    const loadedCheerio = parseHTML(body);
    loadedCheerio('.sharedaddy, script, style').remove();

    return loadedCheerio('.entry-content').html() ?? '';
  }
}

export default new PenAndPaperTranslations();
