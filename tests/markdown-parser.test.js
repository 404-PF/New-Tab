import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { injectScript } from './helpers/inject-script.js';

beforeAll(() => {
  injectScript('src/ai/markdown-parser.js');
});

beforeEach(() => {
  MarkdownParser.clearCache();
});

describe('MarkdownParser URL sanitization', () => {
  it('renders safe links and images', () => {
    const html = MarkdownParser.parse('Visit [site](https://example.com) and ![logo](https://example.com/logo.png)');

    expect(html).toContain('<a href="https://example.com/" target="_blank" rel="noopener noreferrer" class="md-link">site</a>');
    // DOMParser normalizes self-closing tags, so /> becomes >
    expect(html).toMatch(/<img src="https:\/\/example.com\/logo.png" alt="logo" class="md-image"\s*\/?>/);
  });

  it('does not double-encode existing escapes in relative URLs but encodes spaces', () => {
    const escaped = MarkdownParser.parse('[doc](guide/hello%20world.md)');
    const spaced = MarkdownParser.parse('[doc](my file.md)');

    expect(escaped).toContain('href="guide/hello%20world.md"');
    expect(escaped).not.toContain('%2520');
    expect(spaced).toContain('href="my%20file.md"');
  });

  it('strips link and image titles from the URL and emits them as title attributes', () => {
    const link = MarkdownParser.parse('[x](https://a.test/p "Home page")');
    const image = MarkdownParser.parse('![a](https://a.test/x.png "title")');

    expect(link).toContain('<a href="https://a.test/p" title="Home page"');
    expect(image).toMatch(/<img src="https:\/\/a.test\/x.png" alt="a" title="title"/);
    expect(link).not.toContain('%20');
    expect(image).not.toContain('%20');
  });

  it('handles escaped quotes, parentheses inside titles, and angle-bracket destinations', () => {
    const escaped = MarkdownParser.parse('[x](https://a.test/p \'John\\\'s link\')');
    const parens = MarkdownParser.parse('[x](https://a.test/p "a ) b")');
    const bracketed = MarkdownParser.parse('[x](<https://a.test/p> "title")');

    expect(escaped).toContain('<a href="https://a.test/p" title="John\'s link"');
    expect(parens).toContain('<a href="https://a.test/p" title="a ) b"');
    expect(bracketed).toContain('<a href="https://a.test/p" title="title"');
  });

  it('treats only CommonMark whitespace as a title separator', () => {
    const html = MarkdownParser.parse('[x](https://a.test/p\u00A0"q")');

    expect(html).toContain('href="https://a.test/p%C2%A0%22q%22"');
    expect(html).not.toContain('title=');
  });

  it('unescapes markdown punctuation and restores inline code inside titles', () => {
    const escaped = MarkdownParser.parse('[x](https://a.test "a \\* b")');
    const code = MarkdownParser.parse('[x](https://a.test/p "Use `code`")');

    expect(escaped).toContain('title="a * b"');
    expect(code).toContain('title="Use `code`"');
    expect(code).not.toContain('<code');
  });

  it('rejects unsafe link and image protocols', () => {
    const html = MarkdownParser.parse('Bad [link](javascript:alert(1)) and ![img](javascript:alert(1))');

    expect(html).toContain('Bad link and img');
    expect(html).not.toContain('<a href="javascript:');
    expect(html).not.toContain('<img src="javascript:');
  });

  it('rejects SVG data URI images (can contain embedded scripts)', () => {
    const html = MarkdownParser.parse('![svg](data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9ImFsZXJ0KDEpIi8+)');

    expect(html).not.toContain('data:image/svg+xml');
    expect(html).not.toContain('<img');
  });

  it('allows safe raster data URI images', () => {
    const html = MarkdownParser.parse('![png](data:image/png;base64,iVBORw0KGgo=)');

    expect(html).toContain('data:image/png;base64');
  });

  it('rejects data URI images without base64 encoding', () => {
    const html = MarkdownParser.parse('![png](data:image/png;charset=utf8,evil)');

    expect(html).not.toContain('data:image/png');
    expect(html).not.toContain('<img');
  });

  it('preserves normal non-absolute markdown URLs', () => {
    const html = MarkdownParser.parse('Read [docs](guide/intro.md)');

    expect(html).toContain('<a href="guide/intro.md" target="_blank" rel="noopener noreferrer" class="md-link">docs</a>');
  });

  it('sanitizes malformed non-protocol markdown URLs', () => {
    const html = MarkdownParser.parse('Broken [link](hello world)');

    expect(html).toContain('<a href="hello%20world" target="_blank" rel="noopener noreferrer" class="md-link">link</a>');
    expect(html).not.toContain('href="hello world"');
  });

  it('preserves query string characters in safe URLs', () => {
    const html = MarkdownParser.parse('Search [docs](https://example.com/?a=1&b=2)');

    expect(html).toContain('<a href="https://example.com/?a=1&amp;b=2" target="_blank" rel="noopener noreferrer" class="md-link">docs</a>');
    expect(html).not.toContain('&amp;amp;');
  });

  it('escapes quote characters in image alt text', () => {
    const html = MarkdownParser.parse('![a"b\'c](https://example.com/image.png)');

    // Double-quote is escaped to &quot;; single-quote may be normalized by DOMParser
    expect(html).toContain('alt="a&quot;b');
    expect(html).toMatch(/alt="a&quot;b(&#39;|')c"/);
    expect(html).toContain('<img src="https://example.com/image.png"');
    expect(html).toContain('class="md-image"');
  });

  it('preserves escaped parentheses in markdown URLs', () => {
    const html = MarkdownParser.parse('Read [docs](https://example.com/a\\(b\\))');

    expect(html).toContain('<a href="https://example.com/a(b)" target="_blank" rel="noopener noreferrer" class="md-link">docs</a>');
    expect(html).not.toContain('a/(b/)');
  });
});

describe('MarkdownParser HTML sanitization', () => {
  it('escapes script tags in raw text (defense in depth)', () => {
    const html = MarkdownParser.parse('Hello <script>alert("xss")</script> world');

    // The markdown parser escapes HTML first, so script tags become safe text
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('Hello');
    expect(html).toContain('world');
  });

  it('escapes script tags inside markdown formatting', () => {
    const html = MarkdownParser.parse('**bold <script>alert("xss")</script> text**');

    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('<strong>');
  });

  it('escapes svg elements with event handlers', () => {
    const html = MarkdownParser.parse('Hello <svg onload="alert(1)">world</svg>');

    expect(html).not.toContain('<svg');
    expect(html).toContain('&lt;svg');
    expect(html).toContain('Hello');
    expect(html).toContain('world');
  });

  it('escapes img tags with onerror handlers in raw text', () => {
    const html = MarkdownParser.parse('<img src=x onerror="alert(1)">');

    // Escaped by escapeHTML, not rendered as actual HTML
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });

  it('preserves allowed tags from markdown parsing', () => {
    const html = MarkdownParser.parse('**bold** and *italic* and `code`');

    expect(html).toContain('<strong>');
    expect(html).toContain('<em>');
    expect(html).toContain('<code');
  });

  it('preserves allowed attributes on links', () => {
    const html = MarkdownParser.parse('[link](https://example.com)');

    expect(html).toContain('<a href="https://example.com/"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it('strips disallowed attributes from markdown-generated tags', () => {
    // Construct HTML that would come from markdown parsing with a disallowed attribute
    const dirtyHtml = '<p onclick="alert(1)" class="md-paragraph">text</p>';
    const sanitized = MarkdownParser.sanitizeHTML(dirtyHtml);

    expect(sanitized).not.toContain('onclick');
    expect(sanitized).toContain('<p');
    expect(sanitized).toContain('text');
  });

  it('removes iframe tags via sanitizer', () => {
    const dirtyHtml = '<p>Hello</p><iframe src="evil.com"></iframe><p>world</p>';
    const sanitized = MarkdownParser.sanitizeHTML(dirtyHtml);

    expect(sanitized).not.toContain('<iframe');
    expect(sanitized).toContain('Hello');
    expect(sanitized).toContain('world');
  });

  it('removes object and embed tags via sanitizer', () => {
    const dirtyHtml = '<object data="evil.swf"></object><embed src="evil.swf"><p>safe</p>';
    const sanitized = MarkdownParser.sanitizeHTML(dirtyHtml);

    expect(sanitized).not.toContain('<object');
    expect(sanitized).not.toContain('<embed');
    expect(sanitized).toContain('<p>safe</p>');
  });

  it('sanitizeHTML is exposed as public API', () => {
    expect(typeof MarkdownParser.sanitizeHTML).toBe('function');
  });

  it('sanitizeHTML removes dangerous content', () => {
    const html = MarkdownParser.sanitizeHTML('<script>alert(1)</script><p>safe</p>');

    expect(html).not.toContain('<script>');
    expect(html).toContain('<p>safe</p>');
  });

  it('sanitizeHTML strips event handler attributes', () => {
    const html = MarkdownParser.sanitizeHTML('<div onmouseover="alert(1)">hover me</div>');

    expect(html).not.toContain('onmouseover');
    expect(html).toContain('hover me');
  });

  it('sanitizeHTML preserves class attributes', () => {
    const html = MarkdownParser.sanitizeHTML('<p class="md-paragraph">text</p>');

    expect(html).toContain('class="md-paragraph"');
    expect(html).toContain('text');
  });

  it('sanitizeHTML strips javascript: protocol URLs', () => {
    const html = MarkdownParser.sanitizeHTML('<a href="javascript:alert(1)">click me</a>');

    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('href');
    expect(html).toContain('click me');
  });

  it('sanitizeHTML restricts input type to checkbox', () => {
    const html = MarkdownParser.sanitizeHTML('<input type="hidden" name="evil" value="payload">');

    expect(html).not.toContain('type=');
    expect(html).not.toContain('name=');
    expect(html).not.toContain('value=');
  });

  it('sanitizeHTML preserves checkbox input', () => {
    const html = MarkdownParser.sanitizeHTML('<input type="checkbox" checked disabled>');

    expect(html).toContain('type="checkbox"');
    expect(html).toContain('checked');
    expect(html).toContain('disabled');
  });

  it('sanitizeHTML handles empty input', () => {
    expect(MarkdownParser.sanitizeHTML('')).toBe('');
    expect(MarkdownParser.sanitizeHTML(null)).toBe('');
    expect(MarkdownParser.sanitizeHTML(undefined)).toBe('');
  });

  it('sanitizeHTML blocks javascript: URLs that bypass URL parsing', () => {
    // Use malformed URLs that cause new URL() to throw
    const html = MarkdownParser.sanitizeHTML('<a href="javascript:alert(1)">xss</a>');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('href');
    expect(html).toContain('xss');
  });

  it('sanitizeHTML blocks vbscript: URLs', () => {
    const html = MarkdownParser.sanitizeHTML('<a href="vbscript:MsgBox(1)">click</a>');
    expect(html).not.toContain('vbscript:');
    expect(html).not.toContain('href');
    expect(html).toContain('click');
  });

  it('sanitizeHTML blocks protocol-relative URLs', () => {
    const html = MarkdownParser.sanitizeHTML('<a href="//evil.com">click</a>');
    expect(html).not.toContain('//evil.com');
    expect(html).not.toContain('href');
    expect(html).toContain('click');
  });

  it('sanitizeHTML blocks SVG data URI images', () => {
    const html = MarkdownParser.sanitizeHTML('<img src="data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9ImFsZXJ0KDEpIi8+" alt="svg">');
    expect(html).not.toContain('data:image/svg+xml');
    expect(html).not.toContain('src=');
  });

  it('sanitizeHTML allows safe raster data URI images', () => {
    const html = MarkdownParser.sanitizeHTML('<img src="data:image/png;base64,iVBORw0KGgo=" alt="png">');
    expect(html).toContain('data:image/png;base64');
    expect(html).toContain('src=');
  });

  it('sanitizeHTML rejects data URI images without base64 encoding', () => {
    const html = MarkdownParser.sanitizeHTML('<img src="data:image/png;charset=utf8,evil" alt="png">');
    expect(html).not.toContain('data:image/png');
    expect(html).not.toContain('src=');
  });

  it('sanitizeHTML adds rel="noopener noreferrer" to target="_blank" links missing rel', () => {
    const html = MarkdownParser.sanitizeHTML('<a href="https://example.com" target="_blank">link</a>');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it('sanitizeHTML preserves existing rel with noopener on target="_blank" links', () => {
    const html = MarkdownParser.sanitizeHTML('<a href="https://example.com" target="_blank" rel="noopener noreferrer">link</a>');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it('sanitizeHTML does not add rel to links without target="_blank"', () => {
    const html = MarkdownParser.sanitizeHTML('<a href="https://example.com">link</a>');
    expect(html).toContain('href="https://example.com"');
    expect(html).not.toContain('rel=');
  });
});

describe('MarkdownParser blockquote and list rendering', () => {
  /**
   * Parse markdown into a DOM container so tests can assert structural
   * relationships (e.g. a list being a descendant of a blockquote)
   * instead of matching independent HTML fragments.
   * @param {string} markdown - Markdown input
   * @returns {HTMLDivElement} Container with parsed HTML
   */
  function parseToContainer(markdown) {
    const container = document.createElement('div');
    container.innerHTML = MarkdownParser.parse(markdown);
    return container;
  }

  it('renders unordered list items inside a blockquote', () => {
    const container = parseToContainer('> - item1\n> - item2');
    const blockquote = container.querySelector('blockquote.md-blockquote');
    const items = blockquote.querySelectorAll('li.md-list-item');

    expect(blockquote).not.toBeNull();
    expect(blockquote.querySelector('ul.md-list-ul')).not.toBeNull();
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toBe('item1');
    expect(items[1].textContent).toBe('item2');
    // Items must render as list items, not literal text
    expect(blockquote.textContent).not.toContain('- item1');
  });

  it('renders a single list item inside a blockquote', () => {
    const container = parseToContainer('> - only item');
    const blockquote = container.querySelector('blockquote.md-blockquote');

    expect(blockquote).not.toBeNull();
    expect(blockquote.querySelector('ul.md-list-ul')).not.toBeNull();
    expect(blockquote.querySelectorAll('li.md-list-item')).toHaveLength(1);
    expect(blockquote.querySelector('li.md-list-item').textContent).toBe('only item');
  });

  it('renders ordered lists inside a blockquote', () => {
    const container = parseToContainer('> 1. first\n> 2. second');
    const blockquote = container.querySelector('blockquote.md-blockquote');
    const items = blockquote.querySelectorAll('li.md-list-item');

    expect(blockquote).not.toBeNull();
    expect(blockquote.querySelector('ol.md-list-ol')).not.toBeNull();
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toBe('first');
    expect(items[1].textContent).toBe('second');
  });

  it('renders task lists inside a blockquote', () => {
    const container = parseToContainer('> - [ ] todo\n> - [x] done');
    const blockquote = container.querySelector('blockquote.md-blockquote');

    expect(blockquote).not.toBeNull();
    expect(blockquote.querySelector('ul.md-task-list')).not.toBeNull();
    expect(blockquote.querySelectorAll('input[type="checkbox"]')).toHaveLength(2);
    expect(blockquote.querySelectorAll('input[type="checkbox"]')[1].checked).toBe(true);
    expect(blockquote.querySelector('span.md-task-checked').textContent).toBe('done');
  });

  it('keeps text and list items inside a blockquote', () => {
    const container = parseToContainer('> intro text\n> - item1\n> - item2');
    const blockquote = container.querySelector('blockquote.md-blockquote');

    expect(blockquote).not.toBeNull();
    expect(blockquote.textContent).toContain('intro text');
    expect(blockquote.querySelector('ul.md-list-ul')).not.toBeNull();
    expect(blockquote.querySelectorAll('li.md-list-item')).toHaveLength(2);
  });

  it('renders inline formatting in plain blockquote text', () => {
    const container = parseToContainer('> **bold** and *italic* and `code`');
    const blockquote = container.querySelector('blockquote.md-blockquote');

    expect(blockquote.querySelector('strong')).not.toBeNull();
    expect(blockquote.querySelector('em')).not.toBeNull();
    expect(blockquote.querySelector('code.md-inline-code')).not.toBeNull();
  });

  it('renders links in plain blockquote text', () => {
    const container = parseToContainer('> see [site](https://example.com)');
    const blockquote = container.querySelector('blockquote.md-blockquote');
    const link = blockquote.querySelector('a.md-link');

    expect(link).not.toBeNull();
    expect(link.getAttribute('href')).toBe('https://example.com/');
    expect(link.textContent).toBe('site');
  });

  it('escapes raw HTML in plain blockquote text', () => {
    const container = parseToContainer('> hello <b>world</b>');
    const blockquote = container.querySelector('blockquote.md-blockquote');

    expect(blockquote.querySelector('b')).toBeNull();
    expect(blockquote.textContent).toContain('<b>world</b>');
  });

  it('escapes raw <blockquote> tags written inline in text', () => {
    // Regression: the whole-blockquote protection regex matched user-authored
    // tags too, restoring them as live HTML instead of escaping them
    const container = parseToContainer('prefix <blockquote>raw</blockquote> suffix');

    expect(container.querySelector('blockquote')).toBeNull();
    expect(container.textContent).toContain('<blockquote>raw</blockquote>');
    // The line stays a single paragraph — the tag must not split it
    const paragraphs = container.querySelectorAll('p.md-paragraph');
    expect(paragraphs).toHaveLength(1);
    expect(paragraphs[0].textContent).toBe('prefix <blockquote>raw</blockquote> suffix');
  });

  it('escapes a raw <blockquote> tag alone on a line', () => {
    // Regression: the paragraph parser's startsWith('<blockquote') guard
    // (leftover from before blockquotes were tokenized) let a lone raw tag
    // through unescaped
    const container = parseToContainer('<blockquote>raw</blockquote>');

    expect(container.querySelector('blockquote')).toBeNull();
    expect(container.querySelector('p.md-paragraph').textContent).toBe('<blockquote>raw</blockquote>');
    expect(container.innerHTML).toContain('&lt;blockquote&gt;');
  });

  it('escapes raw block-level tags in plain blockquote text', () => {
    // Regression: the h1-h6 / hr / list protection inside
    // parseBlockquoteContent matched user-authored tags too, restoring them
    // as live HTML instead of escaping them
    const container = parseToContainer('> a <h1>x</h1> <hr> <ul>y</ul> <ol>z</ol> b');
    const blockquote = container.querySelector('blockquote.md-blockquote');

    expect(blockquote).not.toBeNull();
    expect(blockquote.querySelector('h1')).toBeNull();
    expect(blockquote.querySelector('hr')).toBeNull();
    expect(blockquote.querySelector('ul')).toBeNull();
    expect(blockquote.querySelector('ol')).toBeNull();
    expect(blockquote.textContent).toContain('<h1>x</h1>');
    expect(blockquote.textContent).toContain('<hr>');
    expect(blockquote.textContent).toContain('<ul>y</ul>');
    expect(blockquote.textContent).toContain('<ol>z</ol>');
  });

  it('escapes raw HTML that copies generated class names inside a blockquote', () => {
    // Regression: the blockquote protection regexes identified generated
    // blocks by class-name patterns in the text, so raw user HTML that
    // copied them (md-header, md-hr, md-list, md-table-wrapper) bypassed
    // parseInline escaping and rendered as live markup. Generated blocks
    // are now tokenized at the point of creation, so spoofed tags stay
    // plain text.
    const container = parseToContainer(
      '> <h1 class="md-header md-header-1">x</h1>\n' +
      '> <hr class="md-hr">\n' +
      '> <ul class="md-list md-list-ul"><li>y</li></ul>\n' +
      '> <div class="md-table-wrapper">t</div>\n' +
      '> <div class="md-code-block">c</div>'
    );
    const blockquote = container.querySelector('blockquote.md-blockquote');

    expect(blockquote).not.toBeNull();
    expect(blockquote.querySelector('h1')).toBeNull();
    expect(blockquote.querySelector('hr')).toBeNull();
    expect(blockquote.querySelector('ul')).toBeNull();
    expect(blockquote.querySelector('li')).toBeNull();
    expect(blockquote.querySelector('div')).toBeNull();
    expect(blockquote.textContent).toContain('<h1 class="md-header md-header-1">x</h1>');
    expect(blockquote.textContent).toContain('<hr class="md-hr">');
    expect(blockquote.textContent).toContain('<ul class="md-list md-list-ul"><li>y</li></ul>');
    expect(blockquote.textContent).toContain('<div class="md-table-wrapper">t</div>');
    expect(blockquote.textContent).toContain('<div class="md-code-block">c</div>');
  });

  it('renders real generated blocks while escaping spoofed copies beside them', () => {
    // Real markdown blocks must still render as markup even when the user
    // also writes raw HTML that mimics the generated class names
    const container = parseToContainer(
      '> # real header\n' +
      '> <h1 class="md-header md-header-1">fake</h1>\n' +
      '> - real item\n' +
      '> <ul class="md-list md-list-ul">fake</ul>'
    );
    const blockquote = container.querySelector('blockquote.md-blockquote');

    expect(blockquote).not.toBeNull();
    expect(blockquote.querySelectorAll('h1.md-header')).toHaveLength(1);
    expect(blockquote.querySelector('h1.md-header').textContent).toBe('real header');
    expect(blockquote.querySelectorAll('ul.md-list-ul')).toHaveLength(1);
    expect(blockquote.querySelector('li.md-list-item').textContent).toBe('real item');
    expect(blockquote.textContent).toContain('<h1 class="md-header md-header-1">fake</h1>');
    expect(blockquote.textContent).toContain('<ul class="md-list md-list-ul">fake</ul>');
  });

  it('escapes raw HTML that copies generated class names in plain text', () => {
    // Regression: the main pipeline protected code-block HTML with a
    // post-hoc regex, and the paragraph parser unwrapped parts starting
    // with generated-looking tags (<h1>, <div>, <ul>, ...). Both let raw
    // user HTML with copied class names render as live markup.
    const container = parseToContainer(
      '<div class="md-code-block">t</div>\n\n' +
      '<h1>raw</h1>\n\n' +
      '<hr class="md-hr">\n\n' +
      '<ul class="md-list md-list-ul"><li>y</li></ul>'
    );

    expect(container.querySelector('div.md-code-block')).toBeNull();
    expect(container.querySelector('h1')).toBeNull();
    expect(container.querySelector('hr')).toBeNull();
    expect(container.querySelector('ul')).toBeNull();
    expect(container.textContent).toContain('<div class="md-code-block">t</div>');
    expect(container.textContent).toContain('<h1>raw</h1>');
    expect(container.textContent).toContain('<hr class="md-hr">');
    expect(container.textContent).toContain('<ul class="md-list md-list-ul"><li>y</li></ul>');
  });

  it('keeps quoted fenced code blocks intact when content looks like markdown', () => {
    const container = parseToContainer('> ```\n> - item\n> # header\n> ---\n> ```');
    const blockquote = container.querySelector('blockquote.md-blockquote');
    const code = blockquote.querySelector('div.md-code-block code');

    expect(blockquote).not.toBeNull();
    expect(code).not.toBeNull();
    expect(code.textContent).toBe('- item\n# header\n---');
    expect(blockquote.querySelector('li.md-list-item')).toBeNull();
    expect(blockquote.querySelector('h1')).toBeNull();
    expect(blockquote.querySelector('hr')).toBeNull();
  });

  it('keeps quoted fenced code blocks with table-like content intact', () => {
    const container = parseToContainer('> ```\n> | a | b |\n> |---|---|\n> ```');
    const blockquote = container.querySelector('blockquote.md-blockquote');
    const code = blockquote.querySelector('div.md-code-block code');

    expect(blockquote).not.toBeNull();
    expect(code).not.toBeNull();
    expect(code.textContent).toBe('| a | b |\n|---|---|');
    expect(blockquote.querySelector('table')).toBeNull();
  });

  it('keeps multiline code blocks intact when content looks like markdown', () => {
    const container = parseToContainer('```\nline one\n- item\n# header\n```');
    const code = container.querySelector('div.md-code-block code');

    expect(code).not.toBeNull();
    expect(code.textContent).toBe('line one\n- item\n# header');
    expect(container.querySelector('li.md-list-item')).toBeNull();
    expect(container.querySelector('h1')).toBeNull();
  });

  it('renders plain unordered lists (lines are not dropped)', () => {
    const container = parseToContainer('- item1\n- item2');

    expect(container.querySelector('ul.md-list-ul')).not.toBeNull();
    expect(container.querySelectorAll('li.md-list-item')).toHaveLength(2);
    expect(container.querySelectorAll('li.md-list-item')[0].textContent).toBe('item1');
    expect(container.querySelectorAll('li.md-list-item')[1].textContent).toBe('item2');
  });

  it('renders plain ordered lists (lines are not dropped)', () => {
    const container = parseToContainer('1. first\n2. second');

    expect(container.querySelector('ol.md-list-ol')).not.toBeNull();
    expect(container.querySelectorAll('li.md-list-item')).toHaveLength(2);
  });

  it('renders a regular list item after closing an open task list', () => {
    const container = parseToContainer('- [ ] task\n- plain item');
    const lists = container.querySelectorAll('ul.md-list');

    expect(lists).toHaveLength(2);
    expect(lists[0].classList.contains('md-task-list')).toBe(true);
    expect(lists[1].classList.contains('md-task-list')).toBe(false);
    expect(lists[1].textContent).toContain('plain item');
  });

  it('does not drop an item when a dedent closes all open lists (regression #612)', () => {
    // "  - a\n- b" previously dropped "b" because dedentTo emptied listStack
    const container = parseToContainer('  - a\n- b');
    const items = container.querySelectorAll('li.md-list-item');

    expect(items).toHaveLength(2);
    expect(items[0].textContent).toBe('a');
    expect(items[1].textContent).toBe('b');
  });

  it('renders a fenced code block that follows paragraph text as a real code block', () => {
    // Regression: the code-block regexes consumed the newline before the
    // fence, gluing the block to the previous line so the paragraph parser
    // escaped the whole code block as literal text
    const container = parseToContainer('Some text\n```js\ncode\n```');
    const code = container.querySelector('div.md-code-block code');

    expect(code).not.toBeNull();
    expect(code.textContent).toBe('code');
    expect(container.querySelector('p.md-paragraph').textContent).toContain('Some text');
    expect(container.innerHTML).not.toContain('&lt;div');
    expect(container.innerHTML).not.toContain('&lt;pre');
  });

  it('renders a code block after paragraph text without a blank line as a sibling block', () => {
    // Regression: the code block's placeholder token sat on the second line
    // of a paragraph block, so parseParagraphs merged it into the <p> and
    // restoreBlockTokens expanded a <div> inside the <p> (invalid HTML)
    const container = parseToContainer('Some text\n```js\ncode\n```');
    const paragraph = container.querySelector('p.md-paragraph');
    const codeBlock = container.querySelector('div.md-code-block');

    expect(paragraph).not.toBeNull();
    expect(codeBlock).not.toBeNull();
    expect(paragraph.textContent).toContain('Some text');
    expect(paragraph.textContent).not.toContain('code');
    // The code block must be a sibling of the paragraph, not nested inside it
    expect(paragraph.contains(codeBlock)).toBe(false);
    expect(codeBlock.parentElement).toBe(paragraph.parentElement);
    expect(container.querySelector('p.md-paragraph div.md-code-block')).toBeNull();
  });

  it('keeps code blocks inside a blockquote intact when quote text follows without a blank line', () => {
    // The same placeholder-token merge must not split blockquote HTML: a
    // code block nested inside a <blockquote> stays put even when the quote
    // has no blank lines around the block
    const container = parseToContainer('> intro\n> ```js\n> code\n> ```\n> outro');
    const blockquote = container.querySelector('blockquote.md-blockquote');
    const codeBlock = blockquote.querySelector('div.md-code-block');
    const code = codeBlock.querySelector('code');

    expect(blockquote).not.toBeNull();
    expect(codeBlock).not.toBeNull();
    expect(code.textContent).toBe('code');
    expect(blockquote.textContent).toContain('intro');
    expect(blockquote.textContent).toContain('outro');
    // No stray paragraph wrappers cut through the blockquote and no
    // placeholder tokens leak into the output
    expect(container.querySelector('p.md-paragraph')).toBeNull();
    expect(blockquote.textContent).not.toContain('\uE000');
  });

  it('keeps a blockquote closed when a code block follows a blank quoted line', () => {
    // Regression: parseParagraphs split blockquote HTML on the blank quoted
    // line, and the blockquote-depth guard (reset per chunk) let the trailing
    // quote line be wrapped in a <p>, escaping the closing </blockquote> as
    // literal text inside the quote. The whole blockquote must be treated as
    // opaque block HTML instead.
    const container = parseToContainer('> line 1\n>\n> ```js\n> code\n> ```\n>\n> line 3');
    const blockquote = container.querySelector('blockquote.md-blockquote');
    const code = blockquote.querySelector('div.md-code-block code');

    expect(blockquote).not.toBeNull();
    expect(code).not.toBeNull();
    expect(code.textContent).toBe('code');
    expect(blockquote.textContent).toContain('line 1');
    expect(blockquote.textContent).toContain('line 3');
    // The closing tag must not be escaped into a paragraph, and no placeholder
    // tokens may leak into the output
    expect(blockquote.textContent).not.toContain('</blockquote>');
    expect(container.querySelector('p.md-paragraph')).toBeNull();
    expect(blockquote.textContent).not.toContain('\uE000');
  });

  it('does not let a blockquote with blank quoted lines swallow following content', () => {
    // Regression: the escaped closing tag left the blockquote open, so
    // unquoted text after it was swallowed inside the blockquote
    const container = parseToContainer('> line 1\n>\n> ```js\n> code\n> ```\n>\n> line 3\n\noutside text');
    const blockquote = container.querySelector('blockquote.md-blockquote');
    const paragraphs = container.querySelectorAll('p.md-paragraph');

    expect(blockquote).not.toBeNull();
    expect(blockquote.textContent).not.toContain('outside text');
    expect(paragraphs.length).toBeGreaterThan(0);
    const lastParagraph = paragraphs[paragraphs.length - 1];
    expect(lastParagraph.textContent).toBe('outside text');
    expect(blockquote.contains(lastParagraph)).toBe(false);
  });

  it('keeps plain text inside a blockquote that contains blank quoted lines', () => {
    // Regression: without any code block, the trailing line of a multiline
    // blockquote was wrapped in a <p> with the closing tag escaped
    const container = parseToContainer('> line 1\n>\n> line 2');
    const blockquote = container.querySelector('blockquote.md-blockquote');

    expect(blockquote).not.toBeNull();
    expect(blockquote.textContent).toContain('line 1');
    expect(blockquote.textContent).toContain('line 2');
    expect(blockquote.textContent).not.toContain('</blockquote>');
    expect(container.querySelector('p.md-paragraph')).toBeNull();
  });

  it('protects every list inside a blockquote, even with many separate lists', () => {
    // Regression: the innermost-list protection loop capped at 50 iterations
    // with a single list matched per pass, leaving later lists escaped as
    // literal text
    const lines = [];
    for (let i = 0; i < 60; i++) {
      lines.push(`> - item${i}`, `> note ${i}`);
    }
    const container = parseToContainer(lines.join('\n'));
    const blockquote = container.querySelector('blockquote.md-blockquote');

    expect(blockquote).not.toBeNull();
    expect(blockquote.querySelectorAll('li.md-list-item')).toHaveLength(60);
    // Unprotected lists would be escaped and appear as literal text
    expect(blockquote.textContent).not.toContain('<ul');
    expect(blockquote.textContent).not.toContain('<li');
  });

  it('resolves nested lists inside a blockquote without leftover placeholder tokens', () => {
    // Regression: inner lists are tokenized before their parents, and a
    // single forward restore pass left the inner token embedded in the
    // outer list's HTML
    const container = parseToContainer('> - outer\n>   - inner');
    const blockquote = container.querySelector('blockquote.md-blockquote');

    expect(blockquote).not.toBeNull();
    expect(blockquote.querySelector('ul.md-list-ul ul.md-list-ul')).not.toBeNull();
    expect(blockquote.querySelectorAll('li.md-list-item')).toHaveLength(2);
    expect(blockquote.querySelectorAll('li.md-list-item')[1].textContent).toBe('inner');
    expect(blockquote.textContent).not.toContain('\uE000');
  });

  it('keeps fenced code blocks containing blank lines intact', () => {
    // Regression: restored code-block HTML passed through parseParagraphs,
    // which split on the blank line inside the code and escaped the tail
    // (leaving an unclosed <div>)
    const container = parseToContainer('```\nline one\n\nline two\n```');
    const code = container.querySelector('div.md-code-block code');

    expect(code).not.toBeNull();
    expect(code.textContent).toBe('line one\n\nline two');
    expect(container.innerHTML).not.toContain('&lt;/code&gt;');
    expect(container.innerHTML).not.toContain('&lt;/pre&gt;');
  });
});

describe('MarkdownParser token-spoofing resistance', () => {
  /**
   * Parse markdown into a DOM container for structural assertions.
   * @param {string} markdown - Markdown input
   * @returns {HTMLDivElement} Container with parsed HTML
   */
  function parseToContainer(markdown) {
    const container = document.createElement('div');
    container.innerHTML = MarkdownParser.parse(markdown);
    return container;
  }

  it('keeps literal token-shaped text as text instead of substituting generated HTML', () => {
    // Block placeholders are unguessable per parse, so user content that
    // merely looks like a token (\uE000BLOCK0\uE000) must not be replaced
    // with a generated block's HTML nor treated as a block boundary. Before
    // the fix, restoreBlockTokens replaced this literal text with the code
    // block's HTML, duplicating it in the output.
    const container = parseToContainer('```js\ncode\n```\n\n\uE000BLOCK0\uE000');
    const paragraphs = container.querySelectorAll('p.md-paragraph');

    // The literal text survives, wrapped in a paragraph like any other text
    expect(container.textContent).toContain('\uE000BLOCK0\uE000');
    expect(paragraphs).toHaveLength(1);
    expect(paragraphs[0].textContent).toBe('\uE000BLOCK0\uE000');
    // Only the real code block renders — the token-shaped text must not be
    // substituted with a copy of its HTML
    expect(container.querySelectorAll('div.md-code-block')).toHaveLength(1);
  });

  it('escapes raw HTML that follows token-shaped text', () => {
    // Regression: a part starting with \uE000 bypassed parseInline entirely,
    // so raw HTML after a token-shaped prefix was injected into the output
    // as live markup (only the final allowlist sanitizer limited it)
    const container = parseToContainer('```\ncode\n```\n\n\uE000BLOCK0\uE000 <img src=x onerror=alert(1)>');

    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('\uE000BLOCK0\uE000');
    expect(container.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(container.querySelectorAll('div.md-code-block')).toHaveLength(1);
  });
});

describe('MarkdownParser ordered list start attribute', () => {
  it('preserves start attribute for lists not beginning at 1', () => {
    const html = MarkdownParser.parse('3. c\n4. d');
    expect(html).toContain('start="3"');
  });

  it('preserves start attribute for the issue example (5. fifth)', () => {
    const html = MarkdownParser.parse('5. fifth\n6. sixth');
    expect(html).toContain('start="5"');
  });

  it('keeps valid start through sanitizeHTML', () => {
    const html = MarkdownParser.sanitizeHTML('<ol start="5" class="md-list"><li>x</li></ol>');
    expect(html).toContain('start="5"');
  });

  it('keeps leading-zero start through sanitizeHTML (parsed as same integer)', () => {
    const html = MarkdownParser.sanitizeHTML('<ol start="05" class="md-list"><li>x</li></ol>');
    expect(html).toContain('start="05"');
  });

  it('strips invalid start values via sanitizeHTML', () => {
    expect(MarkdownParser.sanitizeHTML('<ol start="foo" class="md-list"><li>x</li></ol>')).not.toContain('start=');
    expect(MarkdownParser.sanitizeHTML('<ol start="0" class="md-list"><li>x</li></ol>')).not.toContain('start=');
    expect(MarkdownParser.sanitizeHTML('<ol start="00" class="md-list"><li>x</li></ol>')).not.toContain('start=');
    expect(MarkdownParser.sanitizeHTML('<ol start="-1" class="md-list"><li>x</li></ol>')).not.toContain('start=');
    expect(MarkdownParser.sanitizeHTML('<ol start="1.5" class="md-list"><li>x</li></ol>')).not.toContain('start=');
  });

  it('rejects out-of-range start markers beyond MAX_SAFE_INTEGER', () => {
    const huge = '9007199254740993. big\n9007199254740994. next';
    const html = MarkdownParser.parse(huge);
    expect(html).not.toContain('start="9007199254740993"');
    expect(html).not.toContain('start="9007199254740992"');
  });

  it('rejects out-of-range start via sanitizeHTML (consistent with parse path)', () => {
    expect(MarkdownParser.sanitizeHTML('<ol start="9007199254740993" class="md-list"><li>x</li></ol>')).not.toContain('start=');
    expect(MarkdownParser.sanitizeHTML('<ol start="9007199254740992" class="md-list"><li>x</li></ol>')).not.toContain('start=');
  });
});

describe('MarkdownParser inline code spans', () => {
  function parseToContainer(markdown) {
    const container = document.createElement('div');
    container.innerHTML = MarkdownParser.parse(markdown);
    return container;
  }

  it('keeps formatting inside inline code literal (regression #614)', () => {
    const container = parseToContainer('use `__init__` here and `**kwargs**` and `~~x~~`');
    const codes = container.querySelectorAll('code.md-inline-code');

    expect(codes).toHaveLength(3);
    expect(codes[0].textContent).toBe('__init__');
    expect(codes[1].textContent).toBe('**kwargs**');
    expect(codes[2].textContent).toBe('~~x~~');
    // No emphasis leaked inside the code spans
    expect(codes[0].querySelector('strong')).toBeNull();
    expect(codes[1].querySelector('strong')).toBeNull();
    expect(codes[2].querySelector('del')).toBeNull();
    // Surrounding formatting still renders
    const container2 = parseToContainer('**bold** and `__init__` and *italic*');
    expect(container2.querySelector('strong').textContent).toBe('bold');
    expect(container2.querySelector('em').textContent).toBe('italic');
    expect(container2.querySelector('code.md-inline-code').textContent).toBe('__init__');
  });

  it('attribute-escapes double quotes in inline code inside image alt text', () => {
    const html = MarkdownParser.parse('![`a"b` x](https://example.com/image.png)');
    const container = document.createElement('div');
    container.innerHTML = html;
    const img = container.querySelector('img.md-image');

    expect(img).not.toBeNull();
    expect(img.getAttribute('alt')).toBe('a"b x');
    expect(html).toContain('alt="a&quot;b x"');
    expect(html).not.toContain('alt="a"b');
    // Code HTML must not leak into the attribute
    expect(img.querySelector('code')).toBeNull();
  });

  it('does not double-escape ampersands in image alt text', () => {
    const html = MarkdownParser.parse('![R&D](https://a.test/i.png)');
    const container = document.createElement('div');
    container.innerHTML = html;

    expect(container.querySelector('img').getAttribute('alt')).toBe('R&D');
    expect(html).toContain('alt="R&amp;D"');
    expect(html).not.toContain('&amp;amp;');
  });
});

describe('MarkdownParser cache-key collisions (issue #1091)', () => {
  it('renders distinct HTML for same-length inputs that shared a 32-bit hash key', () => {
    // 'aa' and 'bB' both hash to 3104 with length 2, so the old
    // md_${hash}_${length} cache key returned the first message's cached
    // HTML when the second input was parsed.
    const first = MarkdownParser.parse('aa');
    const second = MarkdownParser.parse('bB');

    expect(first).toContain('aa');
    expect(second).toContain('bB');
    expect(second).not.toContain('aa');
    expect(second).not.toBe(first);
  });

  it('still serves cached HTML for identical markdown', () => {
    const first = MarkdownParser.parse('hello world');
    const second = MarkdownParser.parse('hello world');

    expect(second).toBe(first);
    expect(MarkdownParser.getCacheStats().size).toBe(1);
  });
});

describe('MarkdownParser highlight placeholder collisions (issue #1091)', () => {
  function parseToContainer(markdown) {
    const container = document.createElement('div');
    container.innerHTML = MarkdownParser.parse(markdown);
    return container;
  }

  it('keeps a literal __PLACEHOLDER_0__ in code intact and highlights the real string', () => {
    // Before the fix, highlightCode emitted guessable __PLACEHOLDER_N__
    // tokens and restored them with a first-occurrence .replace(), so the
    // real string's highlight span landed on the forged literal text and
    // the actual placeholder was left raw in the output.
    const container = parseToContainer('```javascript\nconst forged = __PLACEHOLDER_0__;\nconst real = "hello";\n```');
    const code = container.querySelector('div.md-code-block code');

    expect(code).not.toBeNull();

    // The forged literal survives unchanged on its own line
    const textLines = code.textContent.split('\n');
    const forgedLine = textLines.find((line) => line.includes('forged'));
    expect(forgedLine).toContain('__PLACEHOLDER_0__');
    expect(forgedLine).not.toContain('"hello"');

    // The highlight span wraps the real quoted string on its own line
    const htmlLines = code.innerHTML.split('\n');
    const spanLine = htmlLines.find((line) => line.includes('syntax-string'));
    expect(spanLine).not.toBeNull();
    expect(spanLine).toContain('"hello"');
    expect(spanLine).toContain('real');
    expect(spanLine).not.toContain('__PLACEHOLDER_0__');

    // Exactly one string span, and no unguessable tokens left in the output
    const stringSpans = code.querySelectorAll('span.syntax-string');
    expect(stringSpans).toHaveLength(1);
    expect(stringSpans[0].textContent).toBe('"hello"');
    expect(code.innerHTML).not.toContain('\uE000');
  });

  it('keeps a __PLACEHOLDER_1__ lookalike in code from stealing the trailing comment highlight', () => {
    // Before the fix, comments were also protected with guessable
    // __PLACEHOLDER_N__ tokens restored by first-occurrence .replace(), so a
    // literal lookalike placed in ordinary code (where it survives the
    // comment pass) ahead of the real token wrapped the lookalike in the
    // comment span and left the actual trailing comment raw in the output.
    const container = parseToContainer('```javascript\nconst forged = __PLACEHOLDER_1__;\nconst a = "x"; // trailing\n// second comment\n```');
    const code = container.querySelector('div.md-code-block code');

    expect(code).not.toBeNull();

    // The forged literal in ordinary code survives unchanged and is not
    // wrapped in a comment span
    const forgedTextLine = code.textContent.split('\n').find((line) => line.includes('forged'));
    expect(forgedTextLine).toContain('__PLACEHOLDER_1__');
    expect(forgedTextLine).not.toContain('// trailing');

    const forgedHtmlLine = code.innerHTML.split('\n').find((line) => line.includes('forged'));
    expect(forgedHtmlLine).not.toContain('syntax-comment');

    // The actual trailing comment stays wrapped by syntax-comment on the
    // line carrying the real string — under the pre-fix implementation the
    // span landed on the forged literal instead and this line kept a raw
    // placeholder
    const trailingHtmlLine = code.innerHTML.split('\n').find((line) => line.includes('syntax-string'));
    expect(trailingHtmlLine).not.toBeNull();
    expect(trailingHtmlLine).toContain('syntax-comment');
    expect(trailingHtmlLine).toContain('// trailing');

    expect(code.querySelectorAll('span.syntax-comment')).toHaveLength(2);
    expect(code.querySelectorAll('span.syntax-string')).toHaveLength(1);
    expect(code.querySelector('span.syntax-string').textContent).toBe('"x"');
    expect(code.innerHTML).not.toContain('\uE000');
  });

  it('restores a string nested inside a comment without leaking placeholder tokens', () => {
    // Strings are protected before comments, so a comment containing a
    // quoted string embeds the string's placeholder inside the comment's
    // stored HTML. Restoring in creation order skips the inner token (it is
    // no longer in the text) and leaves it raw inside the rendered comment;
    // restoring in reverse creation order exposes the outer comment first,
    // then restores the inner string token.
    const container = parseToContainer('```javascript\nconst a = 1; // say "hi"\n```');
    const code = container.querySelector('div.md-code-block code');

    expect(code).not.toBeNull();
    expect(code.innerHTML).not.toContain('\uE000');

    const comments = code.querySelectorAll('span.syntax-comment');
    expect(comments).toHaveLength(1);
    expect(comments[0].textContent).toBe('// say "hi"');
    expect(code.querySelector('span.syntax-comment span.syntax-string')).not.toBeNull();
    expect(code.querySelector('span.syntax-string').textContent).toBe('"hi"');
  });
});
