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

    const res = await fetchApi(
      `${this.site}/wp-json/wp/v2/pages?per_page=100&_embed=wp:featuredmedia&_fields=id,link,title,_links,_embedded`,
      {
        headers: {
          Accept: 'application/json',
        },
      },
    );

    const text = await res.text();
    if (text.trim().startsWith('<')) {
      throw new Error(
        'REST API returned HTML. Open WebView (globe icon) on this plugin to pass Cloudflare/age gate, then refresh.',
      );
    }

    const pages = JSON.parse(text);
    const novels: Plugin.NovelItem[] = [];

    for (const page of pages) {
      const rawCover = page._embedded?.['wp:featuredmedia']?.[0]?.source_url;
      const cover = this.cleanCover(rawCover);
      if (!cover) continue;

      const path = this.novelPath(page.link);
      if (!path) continue;

      const name = parseHTML(page.title?.rendered || '').text().trim();
      if (!name) continue;

      novels.push({ name, path, cover });
    }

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
