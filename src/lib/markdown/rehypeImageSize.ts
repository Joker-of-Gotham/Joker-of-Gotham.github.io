import { resolve, sep } from 'node:path';
import sharp from 'sharp';

type Node = {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  value?: string;
  children?: Node[];
};

const assets = resolve('public/assets') + sep;
async function dimensions(src: string) {
  if (!src.startsWith('/assets/')) return;
  try {
    const path = resolve('public', decodeURIComponent(src.split(/[?#]/)[0].slice(1)));
    if (!path.startsWith(assets)) return;
    const { width, height } = await sharp(path).metadata();
    if (width && height) return { width, height };
  } catch {
    // Preserve the existing image and its alt text for missing or unsupported files.
  }
}

/** Reserve the aspect ratio before an offscreen illustration starts loading.
 * Legacy posts use both Markdown images and raw HTML figures. */
export default function rehypeImageSize() {
  return async (tree: Node) => {
    const tasks: Promise<void>[] = [];
    function visit(node: Node) {
      if (node.tagName === 'img' && node.properties) {
        const props = node.properties;
        if (typeof props.src === 'string' && !props.width && !props.height) {
          tasks.push(dimensions(props.src).then(size => { if (size) Object.assign(props, size); }));
        }
      }
      if (node.type === 'raw' && node.value?.includes('<img')) {
        const source = node.value;
        const tags = [...source.matchAll(/<img\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)];
        const updates = tags.map(async ([tag]) => {
          const src = tag.match(/\ssrc\s*=\s*["']([^"']+)["']/i)?.[1];
          if (!src || /\s(?:width|height)\s*=/i.test(tag)) return tag;
          const size = await dimensions(src);
          return size ? tag.replace(/^<img/i, `<img width="${size.width}" height="${size.height}"`) : tag;
        });
        tasks.push(Promise.all(updates).then(replacements => {
          let html = source;
          for (let i = tags.length - 1; i >= 0; i--) {
            const start = tags[i].index!;
            html = html.slice(0, start) + replacements[i] + html.slice(start + tags[i][0].length);
          }
          node.value = html;
        }));
      }
      node.children?.forEach(visit);
    }
    visit(tree);
    await Promise.all(tasks);
  };
}
