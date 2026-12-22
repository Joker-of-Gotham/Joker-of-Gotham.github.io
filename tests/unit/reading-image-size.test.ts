import { createMarkdownProcessor } from '@astrojs/markdown-remark';
import { describe, expect, it } from 'vitest';
import rehypeImageSize from '../../src/lib/markdown/rehypeImageSize';

const processor = createMarkdownProcessor({ syntaxHighlight: false, rehypePlugins: [rehypeImageSize] });
const render = async (source: string) => (await (await processor).render(source)).code;
const src = '/assets/images/Agent/orchestration/prov-family.png';

describe('reserve space for article images before lazy loading', () => {
  it('handles Markdown and several legacy images in one figure', async () => {
    const html = await render(`![family](${src})\n\n<figure><img src="${src}" alt="x > y" loading="lazy"><img src='${src}?v=2'></figure>`);
    expect(html.match(/width="625"/g)).toHaveLength(3);
    expect(html.match(/height="281"/g)).toHaveLength(3);
    expect(html).toContain('loading="lazy"');
  });

  it('keeps explicit sizing, code samples, external URLs and missing files unchanged', async () => {
    const html = await render(`<img src="${src}" width="200">\n\n![remote](https://example.org/test.png)\n\n![missing](/assets/missing.png)\n\n\`<img src="${src}">\``);
    expect(html).toContain('width="200"');
    expect(html).not.toContain('height="281"');
    expect(html).toContain('alt="missing"');
  });
});
