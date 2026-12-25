import { Plugin } from '@/types/plugin';
import { fetchApi } from '@libs/fetch';
import { load as parseHTML } from 'cheerio';

class PenAndPaperTranslations implements Plugin.PluginBase {
  id = 'penpaper';
  name = 'Pen and Paper Translations';
  site = 'https://penandpapertranslations.com';
  version = '1.1.3';
  icon = 'src/en/penpaper/icon.png';

  headers = {
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
    Referer: 'https://penandpapertranslations.com',
  };

  cleanCover(src?: string): string | undefined {
    if (!src) return undefined;
    return src
      .replace('https://wp.com', '')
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

    const body = await fetchApi(this.site, { headers: this.headers }).then(res =>
      res.text(),
    );
    const $ = parseHTML(body);

    const ignored = new Set([
      '/',
      '/about/',
      '/contact-me/',
      '/dmca/',
      '/schedule/',
      '/ongoing/',
      '/completed/',
      '/dropped/',
      '/bl/',
    ]);

    const novels: Plugin.NovelItem[] = [];
    const seen = new Set<string>();

    $('a[href]').each((_, el) => {
      const href = $(el).attr('href');
      if (!href || !href.startsWith(this.site)) return;

      const path = this.novelPath(href);
      if (!path || seen.has(path) || ignored.has(path.toLowerCase())) return;

      // Skip chapter links (/2025/..., /2026/...), categories, tags, pagination, feeds, and wp-content
      if (
        /^\/(20\d{2}|category|tag|page|author|feed|wp-content|wp-admin|wp-json)\b/i.test(
          path,
        )
      ) {
        return;
      }

      if (path.includes('#') || path.includes('?')) return;

      const name = $(el).attr('title') || $(el).text().trim();
      if (!name || name.length < 3) return;

      seen.add(path);
      novels.push({ name, path });
    });

    if (novels.length === 0) {
      throw new Error(
        `0 novels found (Title: "${$('title').text().trim()}"). Open WebView (globe icon) on this plugin, wait 5 seconds, then pull to refresh.`,
      );
    }

    return novels;
  }

  async searchNovels(
    searchTerm: string,
    pageNo: number,
  ): Promise<Plugin.NovelItem[]> {
    if (pageNo > 1) return [];
    const query = searchTerm.toLowerCase();
    return (await this.popularNovels(1)).filter(novel =>
      novel.name.toLowerCase().includes(query),
    );
  }

  async parseNovel(novelPath: string): Promise<Plugin.SourceNovel> {
    const body = await fetchApi(this.site + novelPath, {
      headers: this.headers,
    }).then(res => res.text());
    const loadedCheerio = parseHTML(body);

    const novel: Plugin.SourceNovel = {
      path: novelPath,
      name: loadedCheerio('div.wp-block-group h2').first().text().trim(),
      author: 'Unknown',
    };

    novel.cover = this.cleanCover(
      loadedCheerio('figure.wp-block-post-featured-image img')
        .first()
        .attr('src'),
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
    const body = await fetchApi(this.site + chapterPath, {
      headers: this.headers,
    }).then(res => res.text());
    const loadedCheerio = parseHTML(body);
    loadedCheerio('.sharedaddy, script, style').remove();

    return loadedCheerio('.entry-content').html() ?? '';
  }
}

export default new PenAndPaperTranslations();
