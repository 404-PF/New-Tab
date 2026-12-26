// src/ai/markdown-parser.js - Optimized Markdown Parser
// High-performance markdown parser with caching, syntax highlighting, and task list support

const MarkdownParser = (function() {
  'use strict';

  // ============== LRU Cache ==============
  
  /**
   * LRU Cache for parsed markdown results
   */
  class LRUCache {
    constructor(maxSize = 100) {
      this.cache = new Map();
      this.maxSize = maxSize;
    }

    /**
     * Get value from cache
     * @param {string} key - Cache key
     * @returns {*} Cached value or null
     */
    get(key) {
      if (this.cache.has(key)) {
        // Move to end (most recently used)
        const value = this.cache.get(key);
        this.cache.delete(key);
        this.cache.set(key, value);
        return value;
      }
      return null;
    }

    /**
     * Set value in cache
     * @param {string} key - Cache key
     * @param {*} value - Value to cache
     */
    set(key, value) {
      if (this.cache.has(key)) {
        this.cache.delete(key);
      } else if (this.cache.size >= this.maxSize) {
        // Delete oldest entry (first in map)
        const firstKey = this.cache.keys().next().value;
        this.cache.delete(firstKey);
      }
      this.cache.set(key, value);
    }

    /**
     * Clear the cache
     */
    clear() {
      this.cache.clear();
    }

    /**
     * Get cache size
     * @returns {number}
     */
    get size() {
      return this.cache.size;
    }
  }

  // Keyed on the raw markdown string: unlike a 32-bit hash + length key, this
  // can never collide across distinct inputs (e.g. 'aa' and 'bB' hashed alike),
  // which would render another message's cached HTML.
  const cache = new LRUCache(100);

  // ============== Syntax Highlighting ==============
  
  /**
   * Syntax patterns for different languages
   */
  const syntaxPatterns = {
    javascript: {
      keywords: /\b(const|let|var|function|return|if|else|for|while|class|import|export|from|async|await|try|catch|throw|new|this|typeof|instanceof|switch|case|break|continue|default|do|in|of|yield|static|get|set|extends|super)\b/g,
      strings: /(["'`])(?:(?!\1)[^\\]|\\.)*\1/g,
      comments: /(\/\/.*$|\/\*[\s\S]*?\*\/)/gm,
      numbers: /\b(\d+\.?\d*(?:e[+-]?\d+)?)\b/gi,
      booleans: /\b(true|false|null|undefined|NaN|Infinity)\b/g,
      functions: /\b([a-zA-Z_$][a-zA-Z0-9_$]*)\s*(?=\()/g
    },
    typescript: {
      keywords: /\b(const|let|var|function|return|if|else|for|while|class|import|export|from|async|await|try|catch|throw|new|this|typeof|instanceof|switch|case|break|continue|default|do|in|of|yield|static|get|set|extends|super|interface|type|enum|namespace|abstract|implements|public|private|protected|readonly|declare|module|require|as|keyof|infer|never|unknown|any|void|number|string|boolean|object|symbol|bigint)\b/g,
      strings: /(["'`])(?:(?!\1)[^\\]|\\.)*\1/g,
      comments: /(\/\/.*$|\/\*[\s\S]*?\*\/)/gm,
      numbers: /\b(\d+\.?\d*(?:e[+-]?\d+)?)\b/gi,
      booleans: /\b(true|false|null|undefined|NaN|Infinity)\b/g,
      functions: /\b([a-zA-Z_$][a-zA-Z0-9_$]*)\s*(?=\()/g
    },
    python: {
      keywords: /\b(def|class|if|elif|else|for|while|try|except|finally|with|as|import|from|return|yield|raise|pass|break|continue|and|or|not|in|is|lambda|global|nonlocal|assert|del|True|False|None)\b/g,
      strings: /("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g,
      comments: /(#.*$)/gm,
      numbers: /\b(\d+\.?\d*(?:e[+-]?\d+)?j?)\b/gi,
      functions: /\b([a-zA-Z_][a-zA-Z0-9_]*)\s*(?=\()/g,
      decorators: /(@[a-zA-Z_][a-zA-Z0-9_]*)/g
    },
    html: {
      tags: /(<\/?[a-zA-Z][a-zA-Z0-9]*|>)/g,
      attributes: /\s([a-zA-Z-]+)(?==)/g,
      strings: /(["'])(?:(?!\1)[^\\]|\\.)*\1/g,
      comments: /(<!--[\s\S]*?-->)/g
    },
    css: {
      properties: /\b([a-zA-Z-]+)\s*(?=:)/g,
      values: /:\s*([^;{}]+)/g,
      selectors: /([.#]?[a-zA-Z][a-zA-Z0-9_-]*)\s*(?={)/g,
      comments: /(\/\*[\s\S]*?\*\/)/g,
      numbers: /\b(\d+\.?\d*(?:px|em|rem|%|vh|vw|deg|s|ms)?)\b/gi
    },
    json: {
      keys: /("(?:[^"\\]|\\.)*")\s*(?=:)/g,
      strings: /:\s*("(?:[^"\\]|\\.)*")/g,
      numbers: /:\s*(\d+\.?\d*(?:e[+-]?\d+)?)/gi,
      booleans: /:\s*(true|false|null)/g
    },
    bash: {
      keywords: /\b(if|then|else|elif|fi|for|while|do|done|case|esac|function|return|exit|echo|cd|ls|mkdir|rm|cp|mv|cat|grep|sed|awk|export|source|alias|unalias)\b/g,
      strings: /(["'])(?:(?!\1)[^\\]|\\.)*\1/g,
      comments: /(#.*$)/gm,
      variables: /(\$[a-zA-Z_][a-zA-Z0-9_]*|\$\{[^}]+\})/g,
      commands: /\b([a-zA-Z_][a-zA-Z0-9_-]*)\s*(?=\()/g
    }
  };

  /**
   * Escape HTML special characters
   * @param {string} str - String to escape
   * @returns {string} Escaped string
   */
  function escapeHTML(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  /**
   * Escape HTML attribute values.
   * @param {string} str - Raw attribute value
   * @returns {string} Escaped attribute-safe string
   */
  function escapeAttribute(str) {
    return escapeHTML(str)
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * Decode HTML entities from already-escaped markdown fragments.
   * @param {string} str - Escaped fragment
   * @returns {string} Decoded text
   */
  function decodeHTML(str) {
    const div = document.createElement('div');
    div.innerHTML = str;
    return div.textContent || '';
  }

  /**
   * Remove markdown escape backslashes from URL fragments.
   * @param {string} str - Raw URL fragment
   * @returns {string} Unescaped URL fragment
   */
  function unescapeMarkdownUrl(str) {
    return str.replace(/\\(.)/g, '$1');
  }

  /**
   * Validate markdown URLs before rendering them into HTML.
   * @param {string} url - URL extracted from markdown
   * @param {boolean} isImage - Whether the URL belongs to an image
   * @returns {string|null} Sanitized URL or null when unsafe
   */
  function sanitizeMarkdownUrl(url, isImage = false) {
    if (!url || typeof url !== 'string') {
      return null;
    }

    const trimmed = url.trim();
    if (!trimmed) {
      return null;
    }

    const protocolMatch = trimmed.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
    if (protocolMatch) {
      const protocol = protocolMatch[1].toLowerCase();
      const allowedProtocols = isImage
        ? ['http', 'https', 'data', 'blob']
        : ['http', 'https', 'mailto', 'tel'];

      if (!allowedProtocols.includes(protocol)) {
        return null;
      }

      if (isImage && protocol === 'data' && !/^data:image\/(png|jpeg|jpg|gif|webp|avif|bmp|tiff);base64,/i.test(trimmed)) {
        return null;
      }

      try {
        return new URL(trimmed).href;
      } catch {
        return encodeUrlPreservingEscapes(trimmed);
      }
    }

    return encodeUrlPreservingEscapes(trimmed);
  }

  /**
   * Percent-encode a URL without re-encoding existing valid %XX escapes.
   * @param {string} url - Trimmed URL
   * @returns {string} Encoded URL
   */
  function encodeUrlPreservingEscapes(url) {
    return encodeURI(url).replace(/%25([0-9A-Fa-f]{2})/g, '%$1');
  }

  /**
   * Find the closing quote for a link title whose opening quote precedes `start`.
   * @param {string} html - HTML-escaped inline text
   * @param {number} start - Index just after the opening quote
   * @param {string} quote - The quote character (' or ")
   * @returns {number} Index of the matching quote, or -1 if unterminated
   */
  function findClosingQuote(html, start, quote) {
    let cursor = start;
    while (cursor < html.length) {
      const ch = html[cursor];
      if (ch === '\\' && cursor + 1 < html.length) {
        cursor += 2;
        continue;
      }
      if (ch === quote) {
        return cursor;
      }
      cursor++;
    }
    return -1;
  }

  /**
   * Find the closing parenthesis for a group whose opening '(' precedes `start`.
   * @param {string} html - HTML-escaped inline text
   * @param {number} start - Index just after the opening '('
   * @returns {number} Index just after the matching ')', or -1 if unbalanced
   */
  function findClosingParen(html, start) {
    let depth = 1;
    let cursor = start;
    while (cursor < html.length) {
      const ch = html[cursor];
      if (ch === '\\' && cursor + 1 < html.length) {
        cursor += 2;
        continue;
      }
      if ((ch === '"' || ch === '\'') && /\s/.test(html[cursor - 1] || '')) {
        const quoteEnd = findClosingQuote(html, cursor + 1, ch);
        if (quoteEnd !== -1) {
          cursor = quoteEnd + 1;
          continue;
        }
      }
      if (ch === '(') {
        depth++;
      } else if (ch === ')') {
        depth--;
        if (depth === 0) {
          return cursor + 1;
        }
      }
      cursor++;
    }
    return -1;
  }

  /**
   * Replace markdown links and images while preserving balanced parentheses in URLs.
   * @param {string} html - HTML-escaped inline text
   * @param {Function} [formatLabel] - Formatter for link labels (e.g. emphasis)
   * @returns {string} HTML with sanitized links and images
   */
  function replaceMarkdownLinksAndImages(html, formatLabel = (text) => text, depth = 0) {
    const MAX_RECURSION_DEPTH = 8;
    if (depth > MAX_RECURSION_DEPTH) {
      return html;
    }
    let result = '';
    let index = 0;

    while (index < html.length) {
      const isImage = html[index] === '!' && html[index + 1] === '[';
      const isLink = html[index] === '[';

      if (!isImage && !isLink) {
        result += html[index];
        index++;
        continue;
      }

      const textStart = index + (isImage ? 2 : 1);
      let textEnd = -1;
      let bracketDepth = 0;
      for (let j = textStart; j < html.length; j++) {
        const ch = html[j];
        if (ch === '\\' && j + 1 < html.length) {
          j++;
          continue;
        }
        if (ch === '[') {
          bracketDepth++;
        } else if (ch === ']') {
          if (bracketDepth === 0) {
            if (html[j + 1] === '(') {
              textEnd = j;
            }
            break;
          }
          bracketDepth--;
          if (html[j + 1] === '(') {
            const groupEnd = findClosingParen(html, j + 2);
            j = (groupEnd === -1 ? html.length : groupEnd) - 1;
          }
        }
      }

      if (textEnd === -1) {
        result += html[index];
        index++;
        continue;
      }

      const urlStart = textEnd + 2;
      const cursor = findClosingParen(html, urlStart);

      if (cursor === -1) {
        result += html[index];
        index++;
        continue;
      }

      const text = html.slice(textStart, textEnd);
      const target = decodeHTML(html.slice(urlStart, cursor - 1)).trim();
      const titleMatch = target.match(/^(<(?:\\.|[^<>\\\n])*>|(?:\\.|[^ \t\n\r\f\v\\])+)(?:[ \t\n\r\f\v]+(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|\(((?:\\.|[^()\\])*)\)))?$/);
      const url = unescapeMarkdownUrl((titleMatch ? titleMatch[1] : target).replace(/^<(.*)>$/, '$1'));
      const title = titleMatch ? unescapeMarkdownUrl(titleMatch[2] ?? titleMatch[3] ?? titleMatch[4] ?? '') : '';
      const titleAttr = title ? ` title="${escapeAttribute(title)}"` : '';
      const safeUrl = sanitizeMarkdownUrl(url, isImage);

      if (safeUrl) {
        if (isImage) {
          result += `<img src="${escapeAttribute(safeUrl)}" alt="${escapeAttribute(decodeHTML(text))}"${titleAttr} class="md-image" />`;
        } else {
          const innerWithImages = replaceMarkdownLinksAndImages(text, formatLabel, depth + 1);
          const linkContent = formatLabel(innerWithImages);
          result += `<a href="${escapeAttribute(safeUrl)}"${titleAttr} target="_blank" rel="noopener noreferrer" class="md-link">${linkContent}</a>`;
        }
      } else {
        result += !isImage ? formatLabel(replaceMarkdownLinksAndImages(text, formatLabel, depth + 1)) : text;
      }

      index = cursor;
    }

    return result;
  }

  /**
   * Apply bold, italic and strikethrough passes (shared by link labels and body text).
   * @param {string} text - HTML-escaped inline text
   * @returns {string} Text with emphasis converted to HTML tags
   */
  function applyEmphasis(text) {
    let out = text;
    // Bold and Italic (***text*** or ___text___)
    out = out.replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>');
    out = out.replace(/(?<![\p{L}\p{N}_])___(?=\S)(.+?)(?<!\s)___(?![\p{L}\p{N}_])/gu, '<strong><em>$1</em></strong>');

    // Bold (**text** or __text__)
    out = out.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/(?<![\p{L}\p{N}_])__(?=\S)(.+?)(?<!\s)__(?![\p{L}\p{N}_])/gu, '<strong>$1</strong>');

    // Italic (*text* or _text_)
    out = out.replace(/\*(.+?)\*/g, '<em>$1</em>');
    out = out.replace(/(?<![\p{L}\p{N}_])_(?=\S)(.+?)(?<!\s)_(?![\p{L}\p{N}_])/gu, '<em>$1</em>');

    // Strikethrough (~~text~~)
    out = out.replace(/~~(.+?)~~/g, '<del>$1</del>');
    return out;
  }

  const SPAN_PASSES = [
    ['keywords', 'syntax-keyword'],
    ['numbers', 'syntax-number'],
    ['booleans', 'syntax-boolean'],
    ['functions', 'syntax-function'],
    ['decorators', 'syntax-decorator'],
    ['variables', 'syntax-variable'],
  ];

  /**
   * Apply syntax highlighting to code
   * @param {string} code - Code to highlight
   * @param {string} language - Programming language
   * @returns {string} Highlighted HTML
   */
  function highlightCode(code, language) {
    if (!language || !syntaxPatterns[language]) {
      return escapeHTML(code);
    }

    let highlighted = escapeHTML(code);
    const patterns = syntaxPatterns[language];

    // Store original strings to avoid double-escaping. Placeholder tokens
    // use the same unguessable PUA + random-namespace scheme as the block
    // and inline tokens: a fresh namespace per call means user code that
    // merely looks like a placeholder (e.g. a literal __PLACEHOLDER_0__)
    // can never be substituted for generated markup, and the highlight
    // span always lands on the real string/comment occurrence.
    const highlightNs = makeTokenNamespace();
    const highlightToken = (index) => `\uE000${highlightNs}H${index}\uE000`;
    const placeholders = [];
    let placeholderIndex = 0;

    // Extract and protect strings first
    if (patterns.strings) {
      highlighted = highlighted.replace(patterns.strings, (match) => {
        const placeholder = highlightToken(placeholderIndex++);
        placeholders.push({ placeholder, value: `<span class="syntax-string">${match}</span>` });
        return placeholder;
      });
    }

    // Extract and protect comments
    if (patterns.comments) {
      highlighted = highlighted.replace(patterns.comments, (match) => {
        const placeholder = highlightToken(placeholderIndex++);
        placeholders.push({ placeholder, value: `<span class="syntax-comment">${match}</span>` });
        return placeholder;
      });
    }

    // Order matters: later passes match inside earlier spans.
    for (const [key, className] of SPAN_PASSES) {
      if (patterns[key]) {
        highlighted = highlighted.replace(patterns[key], `<span class="${className}">$1</span>`);
      }
    }

    // Restore placeholders. A function replacement avoids $& / $1
    // interpolation of the stored HTML, and only tokens carrying this
    // call's random namespace are restored — identical-looking user text
    // is left alone. Restore in reverse creation order: a comment matched
    // over an already-protected string embeds that string's token inside
    // the comment's stored HTML, so the outer comment must be restored
    // first to expose the inner token for its own restore pass (same
    // reason as restoreBlockTokens).
    for (let i = placeholders.length - 1; i >= 0; i--) {
      const { placeholder, value } = placeholders[i];
      highlighted = highlighted.replace(placeholder, () => value);
    }

    return highlighted;
  }

  // ============== Inline Parsing ==============

  /**
   * Parse inline markdown (bold, italic, code, links)
   * @param {string} text - Text to parse
   * @returns {string} HTML string
   */
  function parseInline(text) {
    // Escape HTML first
    let html = escapeHTML(text);

    // Inline code spans must be literal — protect their contents from the
    // emphasis / strikethrough / link passes that follow. Reuse the same
    // unguessable token-namespace mechanism as fenced blocks: each parse()
    // draws a fresh CSPRNG namespace, so user text that merely looks like a
    // placeholder can never collide with a real one.
    const codeSpans = [];
    const codeSpanTexts = [];
    html = html.replace(/`([^`]+)`/g, (match, content) => {
      const placeholder = `\uE000${tokenNamespace}INLINE${codeSpans.length}\uE000`;
      codeSpans.push(`<code class="md-inline-code">${content}</code>`);
      codeSpanTexts.push(content);
      return placeholder;
    });

    // Links/images must be extracted before emphasis so that '_' and '*' inside
    // URLs (e.g. https://example.com/some_article_name) are not converted to
    // <em>/<strong> before the URL is captured. Link labels are formatted
    // separately so that `[**docs**](url)` still renders emphasis inside the
    // label while the URL stays shielded. Protect every generated link and
    // image tag with a placeholder token so the emphasis regexes below cannot
    // scan inside href/src attributes.
    html = replaceMarkdownLinksAndImages(html, applyEmphasis);

    // Image alt and link/image title attributes must stay plain text — injecting
    // <code> HTML there would corrupt the markup — so restore placeholders inside
    // alt="..." and title="..." with the raw code text first (attribute-escaped).
    // Titles keep their backticks as literal text.
    if (codeSpans.length) {
      html = html.replace(/\b(alt|title)="([^"]*)"/g, (match, attrName, attrContent) => {
        let fixed = attrContent;
        const wrap = attrName === 'title' ? '`' : '';
        for (let i = 0; i < codeSpanTexts.length; i++) {
          const token = `\uE000${tokenNamespace}INLINE${i}\uE000`;
          if (fixed.includes(token)) {
            fixed = fixed.split(token).join(`${wrap}${codeSpanTexts[i].replaceAll('"', '&quot;')}${wrap}`);
          }
        }
        return `${attrName}="${fixed}"`;
      });
    }

    const linkPlaceholders = [];
    const linkNs = tokenNamespace;
    const linkToken = (idx) => `\uE001${linkNs}LINK${idx}\uE001`;
    html = html.replace(/<a\b[^>]*class="md-link"[^>]*>[\s\S]*?<\/a>/g, (m) => {
      const idx = linkPlaceholders.length;
      linkPlaceholders.push(m);
      return linkToken(idx);
    });
    html = html.replace(/<img\b[^>]*class="md-image"[^>]*\/?>/g, (m) => {
      const idx = linkPlaceholders.length;
      linkPlaceholders.push(m);
      return linkToken(idx);
    });

    html = applyEmphasis(html);

    // Restore link/image placeholders before code spans so that code inside
    // link text (e.g. [`code`](url)) is still a token when the code loop runs.
    for (let i = linkPlaceholders.length - 1; i >= 0; i--) {
      const token = linkToken(i);
      html = html.split(token).join(linkPlaceholders[i]);
    }

    // Restore inline code placeholders. Use a function replacement to avoid
    // $& / $1 interpolation of the code HTML.
    if (codeSpans.length) {
      for (let i = 0; i < codeSpans.length; i++) {
        const tokenRe = new RegExp(`\uE000${tokenNamespace}INLINE${i}\uE000`, 'g');
        html = html.replace(tokenRe, () => codeSpans[i]);
      }
    }

    return html;
  }

  // ============== Block Parsing ==============

  // Generated HTML blocks are temporarily replaced with placeholder tokens so
  // later line-based parsers treat them as opaque text. Each parse() call
  // draws a fresh random token namespace, so the full token string is
  // unguessable: user content that merely looks like a token
  // (\uE000...BLOCKn...) can never collide with a real placeholder, be
  // mistaken for a block boundary, or be substituted for generated HTML.
  // (A bare Private Use Area character is NOT enough — PUA characters are
  // valid Unicode and can appear in any markdown input.)
  let tokenNamespace = '';

  /**
   * Generate a fresh unguessable namespace for this parse's block tokens.
   * Restricted to [0-9a-z] so the value is safe to embed in the regexes
   * used by restoreBlockTokens and parseParagraphs. crypto.getRandomValues
   * is a CSPRNG available in every context the parser runs in (the
   * Chromium extension page and the Node test environment), so no
   * Math.random fallback is used — a predictable fallback would let user
   * content forge placeholder tokens.
   * @returns {string}
   */
  function makeTokenNamespace() {
    const randomPart = () => {
      const buf = new Uint32Array(2);
      crypto.getRandomValues(buf);
      return buf[0].toString(36) + buf[1].toString(36);
    };
    return randomPart() + randomPart();
  }

  const blockToken = (index) => `\uE000${tokenNamespace}BLOCK${index}\uE000`;

  /**
   * Restore placeholder tokens back into the protected HTML blocks.
   * @param {string} text - Text containing placeholder tokens
   * @param {string[]} protectedBlocks - Pool of protected HTML blocks
   * @returns {string} Text with placeholders restored
   */
  function restoreBlockTokens(text, protectedBlocks) {
    // Nested blocks (e.g. inner lists are protected before their parents)
    // can embed child tokens inside their HTML, and replace() never rescans
    // its replacement strings. Restore in reverse index order so a parent's
    // embedded child tokens are still present in the text when their own
    // restore pass runs. A function replacement avoids $& / $1 interpolation
    // of the block HTML. Only tokens carrying the current parse's random
    // namespace are restored — identical-looking user text is left alone.
    let result = text;
    for (let i = protectedBlocks.length - 1; i >= 0; i--) {
      const tokenRe = new RegExp(`\uE000${tokenNamespace}BLOCK${i}\uE000`, 'g');
      result = result.replace(tokenRe, () => protectedBlocks[i]);
    }
    return result;
  }

  /**
   * Parse code blocks with syntax highlighting
   * @param {string} text - Text containing code blocks
   * @param {Function} [protect] - Callback that replaces generated block HTML with a placeholder token
   * @returns {string} HTML string
   */
  function parseCodeBlocks(text, protect) {
    // Fenced code blocks with language. The fence must start a line: lines
    // like '> ```' (a fence inside a blockquote) are left for
    // parseBlockquoteContent to handle after the '>' prefixes are stripped.
    text = text.replace(/(^|\n)```(\w*)\n([\s\S]*?)```/g, (match, lineStart, lang, code) => {
      const language = lang ? lang.toLowerCase() : '';
      const languageLabel = lang ? `<span class="md-code-lang">${escapeHTML(lang)}</span>` : '';
      const highlightedCode = highlightCode(code.trim(), language);
      // Preserve the newline before the fence so the block stays on its own
      // line and line-based parsers treat it as a block element. The block is
      // tokenized here, at the point of generation, so later parsers never
      // regex-match user-authored HTML that mimics its markup.
      const blockHtml = `<div class="md-code-block">${languageLabel}<pre><code>${highlightedCode}</code></pre></div>`;
      return lineStart + (protect ? protect(blockHtml) : blockHtml);
    });
    
    // Fenced code blocks without language
    text = text.replace(/(^|\n)```\n?([\s\S]*?)```/g, (match, lineStart, code) => {
      const blockHtml = `<div class="md-code-block"><pre><code>${escapeHTML(code.trim())}</code></pre></div>`;
      return lineStart + (protect ? protect(blockHtml) : blockHtml);
    });
    
    return text;
  }

  /**
   * Parse block-level markdown inside a blockquote's content.
   * Runs the same block parsers as the main pipeline, except blockquotes
   * themselves (to avoid infinite recursion) and paragraphs (so plain quote
   * text keeps its existing inline-only rendering).
   * @param {string} content - Raw blockquote content (after '>' prefixes are stripped)
   * @returns {string} HTML string
   */
  function parseBlockquoteContent(content) {
    const protectedBlocks = [];

    // Replace a generated HTML block with a placeholder token so later passes
    // treat it as opaque text (they cannot re-parse or inline-parse inside it)
    const protect = (match) => {
      protectedBlocks.push(match);
      return blockToken(protectedBlocks.length - 1);
    };

    // Every block parser below tokenizes its own generated HTML at the point
    // of creation, so no pass ever has to identify generated blocks by
    // regex-matching class names in the (user-controlled) text. Whatever
    // remains after these passes is guaranteed to be plain user text, so
    // parseInline escapes raw HTML — including tags that merely copy the
    // generated class names — instead of restoring it as live markup.
    // Code blocks run first; their rendered HTML is multiline, so it is
    // tokenized before the line-based parsers can scan inside the <code>.
    let html = parseCodeBlocks(content, protect);
    html = parseTables(html, protect);
    html = parseHeaders(html, protect);
    html = parseTaskLists(html, protect);
    html = parseLists(html, protect);
    html = parseHorizontalRules(html, protect);

    // Inline-parse the remaining plain text so formatting like **bold** keeps
    // working inside blockquotes.
    html = parseInline(html);
    return restoreBlockTokens(html, protectedBlocks);
  }

  /**
   * Parse blockquotes
   * @param {string} text - Text containing blockquotes
   * @param {Function} protect - Callback that replaces generated blockquote HTML with a placeholder token
   * @returns {string} HTML string
   */
  function parseBlockquotes(text, protect) {
    const lines = text.split('\n');
    let inBlockquote = false;
    let blockquoteContent = [];
    const result = [];

    // Each generated blockquote is protected with a placeholder token right
    // away, so the line-based parsers downstream (task lists, lists, rules,
    // paragraphs) treat the whole quote — including blank quoted lines and
    // nested block HTML — as opaque. Only quotes generated here are ever
    // protected: raw <blockquote> tags written by the user stay plain text
    // and are escaped by parseInline like any other user-authored HTML.
    const closeBlockquote = () => {
      result.push(protect(`<blockquote class="md-blockquote">${parseBlockquoteContent(blockquoteContent.join('\n'))}</blockquote>`));
      inBlockquote = false;
      blockquoteContent = [];
    };

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const blockquoteMatch = line.match(/^>\s?(.*)/);

      if (blockquoteMatch) {
        if (!inBlockquote) {
          inBlockquote = true;
          blockquoteContent = [];
        }
        blockquoteContent.push(blockquoteMatch[1]);
      } else {
        if (inBlockquote) {
          closeBlockquote();
        }
        result.push(line);
      }
    }

    if (inBlockquote) {
      closeBlockquote();
    }

    return result.join('\n');
  }

  /**
   * Parse task lists
   * @param {string} text - Text containing task lists
   * @param {Function} [protect] - Callback that replaces generated list HTML with a placeholder token
   * @returns {string} HTML string
   */
  function parseTaskLists(text, protect) {
    const lines = text.split('\n');
    const result = [];
    let inList = false;
    let listItems = [];

    // Close any open task list, then let the triggering line pass through
    // unchanged so parseLists can render it (plain list items and ordinary
    // text both take this path)
    const closeTaskList = () => {
      if (!inList) return;
      result.push(buildTaskList(listItems, protect));
      inList = false;
      listItems = [];
    };

    for (const line of lines) {
      const taskMatch = line.match(/^[\s]*[-*+]\s+\[([ xX])\]\s+(.*)/);
      if (taskMatch) {
        if (!inList) {
          inList = true;
          listItems = [];
        }
        const isChecked = taskMatch[1].toLowerCase() === 'x';
        listItems.push({
          type: 'task',
          checked: isChecked,
          content: taskMatch[2]
        });
      } else {
        closeTaskList();
        result.push(line);
      }
    }

    closeTaskList();

    return result.join('\n');
  }

  /**
   * Build task list HTML
   * @param {Array} items - Task list items
   * @param {Function} [protect] - Callback that replaces generated list HTML with a placeholder token
   * @returns {string} HTML string
   */
  function buildTaskList(items, protect) {
    const itemsHtml = items.map(item => {
      const checkedAttr = item.checked ? 'checked' : '';
      const checkedClass = item.checked ? 'md-task-checked' : '';
      return `<li class="md-task-item">
        <input type="checkbox" ${checkedAttr} disabled />
        <span class="${checkedClass}">${parseInline(item.content)}</span>
      </li>`;
    }).join('');
    const listHtml = `<ul class="md-list md-list-ul md-task-list">${itemsHtml}</ul>`;
    return protect ? protect(listHtml) : listHtml;
  }

  // List item line patterns: leading whitespace, a `-`/`*`/`+` or `1.`
  // marker, and the item content. Used by parseLists.
  const UNORDERED_LIST_ITEM_RE = /^\s*[-*+]\s+(.*)/;
  const ORDERED_LIST_ITEM_RE = /^\s*(\d+)\.\s+(.*)/;

  /**
   * Parse lists (ordered and unordered) with improved nesting
   * @param {string} text - Text containing lists
   * @param {Function} [protect] - Callback that replaces generated list HTML with a placeholder token
   * @returns {string} HTML string
   */
  function parseLists(text, protect) {
    const lines = text.split('\n');
    const result = [];
    const listStack = [];
    let currentIndent = -1;

    // Close the innermost open list: build its HTML, then attach it to the
    // parent's last item as a nested list, or push it as a top-level block
    const closeTopList = () => {
      const closedList = listStack.pop();
      const listHtml = buildList(closedList.type, closedList.items, protect);
      const parentList = listStack.at(-1);
      if (parentList && parentList.items.length > 0) {
        parentList.items[parentList.items.length - 1].nested = listHtml;
      } else {
        result.push(listHtml);
      }
    };

    // Close every open list nested deeper than the given indent
    const dedentTo = (indent) => {
      while (listStack.length > 0 && listStack.at(-1).indent > indent) {
        closeTopList();
      }
    };

    // Not a list item: close all open lists and let the line pass through
    const flushNonListLine = (line) => {
      while (listStack.length > 0) {
        closeTopList();
      }
      currentIndent = -1;
      result.push(line);
    };

    const openList = (type, indent) => {
      listStack.push({ type, items: [], indent });
    };

    // Add one list-item line, opening or closing lists as the indent and
    // list type require
    const addItem = (line) => {
      const unorderedMatch = line.match(UNORDERED_LIST_ITEM_RE);
      const orderedMatch = line.match(ORDERED_LIST_ITEM_RE);
      if (!unorderedMatch && !orderedMatch) {
        flushNonListLine(line);
        return;
      }

      const indent = line.search(/\S/);
      const isOrdered = !!orderedMatch;
      const content = isOrdered ? orderedMatch[2] : unorderedMatch[1];
      const rawNumberStr = isOrdered ? orderedMatch[1] : null;
      const number = isOrdered ? Number.parseInt(rawNumberStr, 10) : null;
      const listType = isOrdered ? 'ol' : 'ul';

      // Handle indentation changes
      if (indent > currentIndent) {
        // Start new nested list
        openList(listType, indent);
        currentIndent = indent;
      } else if (indent < currentIndent) {
        // Close lists until we reach the right level
        dedentTo(indent);
        currentIndent = indent;
      }

      // If dedent closed every open list, reopen a fresh list so the
      // item is not silently dropped (currentIndent already set above)
      if (listStack.length === 0) {
        openList(listType, indent);
      }

      // Add the item to the current list, closing a type-mismatched list first
      const topList = listStack.at(-1);
      if (topList.type !== listType) {
        // Different list type, close current and start new
        closeTopList();
        openList(listType, indent);
      }
      listStack.at(-1).items.push({ content, number, rawNumberStr, nested: null });
    };

    for (const line of lines) {
      addItem(line);
    }

    // Close any remaining lists
    while (listStack.length > 0) {
      closeTopList();
    }

    return result.join('\n');
  }

  /**
   * Build list HTML with nested support
   * @param {string} type - 'ul' or 'ol'
   * @param {Array} items - List items
   * @param {Function} [protect] - Callback that replaces generated list HTML with a placeholder token
   * @returns {string} HTML string
   */
  function buildList(type, items, protect) {
    const itemsHtml = items.map((item, index) => {
      const nestedHtml = item.nested || '';
      const contentHtml = parseInline(item.content);
      return `<li class="md-list-item">${contentHtml}${nestedHtml}</li>`;
    }).join('');
    
    const raw = items[0]?.rawNumberStr;
    const num = items[0]?.number;
    const isValidStart = raw && /^0*[1-9]\d*$/.test(raw) && Number.isFinite(num) && Number.isSafeInteger(num) && num >= 1;
    const startAttr = type === 'ol' && isValidStart ? ` start="${String(num)}"` : '';
    const listHtml = `<${type} class="md-list md-list-${type}"${startAttr}>${itemsHtml}</${type}>`;
    return protect ? protect(listHtml) : listHtml;
  }

  function parseTableRow(rowLine) {
    let s = rowLine.trim();
    if (s.startsWith('|')) s = s.slice(1);
    if (s.endsWith('|')) {
      let cnt = 0;
      for (let k = s.length - 2; k >= 0 && s[k] === '\\'; k--) cnt++;
      if (cnt % 2 === 0) s = s.slice(0, -1);
    }
    const cells = [];
    let cur = '';
    for (let idx = 0; idx < s.length; idx++) {
      const ch = s[idx];
      if (ch === '|') {
        let cnt = 0;
        for (let p = cur.length - 1; p >= 0 && cur[p] === '\\'; p--) cnt++;
        if (cnt % 2 === 1) {
          cur = cur.slice(0, -1) + '|';
        } else {
          cells.push(cur.trim());
          cur = '';
        }
      } else {
        cur += ch;
      }
    }
    cells.push(cur.trim());
    return cells;
  }

  function normalizeTableRow(cells, targetLen) {
    if (cells.length >= targetLen) return cells.slice(0, targetLen);
    return cells.concat(new Array(targetLen - cells.length).fill(''));
  }

  /**
   * Parse tables
   * @param {string} text - Text containing tables
   * @param {Function} [protect] - Callback that replaces generated table HTML with a placeholder token
   * @returns {string} HTML string
   */
  function parseTables(text, protect) {
    const lines = text.split('\n');
    const result = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const nextLine = lines[i + 1];

      // Check if this is a table (has | and next line has |---|)
      if (line.includes('|') && nextLine && /^\|?[\s-:|]+\|?$/.test(nextLine)) {
        let headerCells = parseTableRow(line);
        const rows = [];
        i += 2; // Skip header and separator

        while (i < lines.length && lines[i].includes('|')) {
          rows.push(parseTableRow(lines[i]));
          i++;
        }

        const maxCols = Math.max(headerCells.length, ...rows.map(r => r.length), 0);
        headerCells = normalizeTableRow(headerCells, maxCols);
        for (let r = 0; r < rows.length; r++) {
          rows[r] = normalizeTableRow(rows[r], maxCols);
        }

        const headerHtml = headerCells.map(cell => `<th class="md-table-header">${parseInline(cell)}</th>`).join('');
        const rowsHtml = rows.map(row => {
          const cellsHtml = row.map(cell => `<td class="md-table-cell">${parseInline(cell)}</td>`).join('');
          return `<tr class="md-table-row">${cellsHtml}</tr>`;
        }).join('');

        const blockHtml = `<div class="md-table-wrapper"><table class="md-table"><thead><tr>${headerHtml}</tr></thead><tbody>${rowsHtml}</tbody></table></div>`;
        result.push(protect ? protect(blockHtml) : blockHtml);
      } else {
        result.push(line);
        i++;
      }
    }

    return result.join('\n');
  }

  /**
   * Parse headers
   * @param {string} text - Text containing headers
   * @param {Function} [protect] - Callback that replaces generated header HTML with a placeholder token
   * @returns {string} HTML string
   */
  function parseHeaders(text, protect) {
    const lines = text.split('\n');
    return lines.map(line => {
      const headerMatch = line.match(/^(#{1,6})\s+(.*)/);
      if (headerMatch) {
        const level = headerMatch[1].length;
        const content = headerMatch[2];
        const blockHtml = `<h${level} class="md-header md-header-${level}">${parseInline(content)}</h${level}>`;
        return protect ? protect(blockHtml) : blockHtml;
      }
      return line;
    }).join('\n');
  }

  /**
   * Parse horizontal rules
   * @param {string} text - Text containing horizontal rules
   * @param {Function} [protect] - Callback that replaces generated rule HTML with a placeholder token
   * @returns {string} HTML string
   */
  function parseHorizontalRules(text, protect) {
    return text.replace(/^[-*_]{3,}$/gm, () => {
      const blockHtml = '<hr class="md-hr" />';
      return protect ? protect(blockHtml) : blockHtml;
    });
  }

  /**
   * Parse paragraphs
   * @param {string} text - Text to parse into paragraphs
   * @returns {string} HTML string
   */
  function parseParagraphs(text) {
    const blocks = text.split(/\n\n+/);
    return blocks.flatMap(block => {
      block = block.trim();
      if (!block) return [];

      // Split at standalone protected-block token lines (placeholders for
      // block-level HTML like code blocks and complete blockquotes) before
      // wrapping so a block that immediately follows a paragraph — with no
      // blank line between them — renders as a sibling block element instead
      // of having its HTML restored inside the <p>. Block-level HTML
      // generated inside a blockquote is protected along with the blockquote
      // itself, so no token line can be nested inside other block HTML here.
      // The regex is namespaced per parse so user text that merely looks
      // like a token is never mistaken for one.
      const tokenLineRe = new RegExp(`^\uE000${tokenNamespace}BLOCK\\d+\uE000$`);
      const tokenPrefix = `\uE000${tokenNamespace}`;
      const parts = [];
      let current = [];
      for (const line of block.split('\n')) {
        if (tokenLineRe.test(line.trim())) {
          if (current.length > 0) {
            parts.push(current.join('\n'));
            current = [];
          }
          parts.push(line);
          continue;
        }
        current.push(line);
      }
      if (current.length > 0) {
        parts.push(current.join('\n'));
      }

      return parts.map(part => {
        part = part.trim();
        if (!part) return '';

        // Don't wrap placeholder-token parts (single-line placeholders for
        // block-level HTML). Every block the parsers generate is tokenized at
        // the point of creation, so any markup reaching this point is raw
        // user-authored HTML and must be escaped by parseInline like the rest
        // of the text — even when it mimics a generated tag or class name.
        // Only parts carrying this parse's random namespace are tokens;
        // user text that merely starts with a PUA character is escaped.
        if (part.startsWith(tokenPrefix)) {
          return part;
        }

        // Handle single line breaks within paragraphs
        const lines = part.split('\n').filter(line => line.trim());
        if (lines.length === 1) {
          return `<p class="md-paragraph">${parseInline(lines[0])}</p>`;
        }

        return `<p class="md-paragraph">${lines.map(line => parseInline(line)).join('<br />')}</p>`;
      }).filter(Boolean);
    }).join('\n\n');
  }

  // ============== HTML Sanitizer ==============

  /**
   * Allowed HTML tags for markdown output.
   * Only these tags will pass through the sanitizer.
   */
  const ALLOWED_TAGS = new Set([
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'p', 'br', 'hr',
    'strong', 'em', 'del', 's', 'u',
    'code', 'pre',
    'blockquote',
    'ul', 'ol', 'li',
    'table', 'thead', 'tbody', 'tr', 'th', 'td',
    'a', 'img',
    'div', 'span',
    'input'
  ]);

  /**
   * Allowed attributes per tag.
   * Tags not listed here allow only the global set.
   */
  const ALLOWED_ATTRS = {
    a: ['href', 'target', 'rel', 'class', 'title'],
    img: ['src', 'alt', 'class', 'title'],
    input: ['type', 'checked', 'disabled', 'class'],
    ol: ['class', 'start'],
    '*': ['class']
  };

  /**
   * Strict allowlist sanitizer using DOMParser.
   * Parses the HTML, walks the DOM tree, and removes any elements
   * or attributes not in the allowlist.
   *
   * Note: Designed for markdown-parsed output where raw HTML has already
   * been escaped by escapeHTML(). For standalone use on untrusted input,
   * escape HTML entities first to prevent tag injection.
   * @param {string} html - HTML string to sanitize
   * @returns {string} Sanitized HTML string
   */
  function sanitizeHTML(html) {
    if (!html || typeof html !== 'string') {
      return '';
    }

    // Use DOMParser to parse the HTML safely
    const parser = new DOMParser();
    const doc = parser.parseFromString(`<div>${html}</div>`, 'text/html');
    const root = doc.body.firstChild;

    if (!root) {
      return '';
    }

    // Walk the DOM tree and remove disallowed elements/attributes
    sanitizeNode(root);

    return root.innerHTML;
  }

  /**
   * Allowed URL protocols for href attributes.
   */
  const ALLOWED_URL_PROTOCOLS = ['http:', 'https:', 'mailto:', 'tel:'];

  /**
   * Allowed URL protocols for img src attributes (includes data: and blob: for inline images).
   */
  const ALLOWED_IMG_PROTOCOLS = ['http:', 'https:', 'data:', 'blob:'];

  /**
   * Recursively sanitize a DOM node and its children.
   * @param {Node} node - DOM node to sanitize
   */
  function sanitizeNode(node) {
    const childNodes = Array.from(node.childNodes);

    for (const child of childNodes) {
      if (child.nodeType === Node.ELEMENT_NODE) {
        const tagName = child.tagName.toLowerCase();

        // Remove disallowed tags entirely (including their children)
        if (!ALLOWED_TAGS.has(tagName)) {
          node.removeChild(child);
          continue;
        }

        // Remove disallowed attributes and validate URLs
        const allowedForTag = [
          ...(ALLOWED_ATTRS[tagName] || []),
          ...(ALLOWED_ATTRS['*'] || [])
        ];
        const attrs = Array.from(child.attributes);
        for (const attr of attrs) {
          if (!allowedForTag.includes(attr.name)) {
            child.removeAttribute(attr.name);
          } else if (attr.name === 'href' && !isSafeUrl(attr.value, ALLOWED_URL_PROTOCOLS)) {
            child.removeAttribute(attr.name);
          } else if (attr.name === 'src' && !isSafeUrl(attr.value, tagName === 'img' ? ALLOWED_IMG_PROTOCOLS : ALLOWED_URL_PROTOCOLS)) {
            child.removeAttribute(attr.name);
          } else if (tagName === 'input' && attr.name === 'type' && attr.value !== 'checkbox') {
            child.removeAttribute(attr.name);
          } else if (attr.name === 'start' && (!/^0*[1-9]\d*$/.test(attr.value) || !Number.isSafeInteger(Number(attr.value)))) {
            child.removeAttribute(attr.name);
          }
        }

        // Ensure target="_blank" links have rel="noopener noreferrer"
        if (tagName === 'a' && child.getAttribute('target') === '_blank') {
          const rel = child.getAttribute('rel') || '';
          if (!rel.includes('noopener')) {
            child.setAttribute('rel', 'noopener noreferrer');
          }
        }

        // Recursively sanitize children
        sanitizeNode(child);
      }
    }
  }

  /**
   * Check if a URL uses a safe protocol.
   * @param {string} url - URL to validate
   * @param {string[]} allowedProtocols - List of allowed protocol strings (e.g. ['http:', 'https:'])
   * @returns {boolean} True if the URL is safe
   */
  function isSafeUrl(url, allowedProtocols) {
    if (!url || typeof url !== 'string') {
      return false;
    }
    const trimmed = url.trim();
    if (!trimmed) {
      return false;
    }
    // Relative URLs and fragment-only URLs are safe
    // Block protocol-relative URLs (//host) which resolve using the page protocol
    if (trimmed.startsWith('//')) {
      return false;
    }
    if (trimmed.startsWith('#') || trimmed.startsWith('/') || trimmed.startsWith('./') || trimmed.startsWith('../')) {
      return true;
    }
    // Check protocol
    try {
      const parsed = new URL(trimmed);
      if (!allowedProtocols.includes(parsed.protocol)) {
        return false;
      }
      // For data: URLs, only allow safe raster image MIME types
      // (SVG can contain embedded scripts; other image types are safe in <img>)
      if (parsed.protocol === 'data:' && !/^data:image\/(png|jpeg|jpg|gif|webp|avif|bmp|tiff);base64,/i.test(trimmed)) {
        return false;
      }
      return true;
    } catch {
      // If URL parsing fails, check if it looks like a protocol-relative URL
      // URLs like "guide/intro.md" or "hello world" are relative and safe
      // URLs like "javascript:alert(1)" contain a colon before any slash
      const colonIndex = trimmed.indexOf(':');
      const slashIndex = trimmed.indexOf('/');
      // If there's no colon, or the colon comes after a slash, it's a relative URL
      if (colonIndex === -1 || (slashIndex !== -1 && colonIndex > slashIndex)) {
        return true;
      }
      // Has a colon before any slash — reject as potentially dangerous scheme
      return false;
    }
  }

  // ============== Main Parse Function ==============

  /**
   * Main parse function with caching
   * @param {string} markdown - Markdown text to parse
   * @returns {string} Safe HTML string
   */
  function parse(markdown) {
    if (!markdown || typeof markdown !== 'string') {
      return '';
    }

    // Check cache first
    const cached = cache.get(markdown);
    if (cached) {
      return cached;
    }

    // Fresh unguessable token namespace for this parse so user content can
    // never forge a placeholder token (see blockToken / makeTokenNamespace)
    tokenNamespace = makeTokenNamespace();

    let html = markdown;
    const protectedBlocks = [];

    // Replace rendered code-block HTML with a placeholder token so the
    // line-based parsers below never scan inside the <code> content
    const protect = (match) => {
      protectedBlocks.push(match);
      return blockToken(protectedBlocks.length - 1);
    };

    // Parse in order of precedence. Every block parser below tokenizes its
    // own generated HTML at the point of creation via the protect callback,
    // so no pass ever identifies generated blocks by regex-matching class
    // names in the (user-controlled) input. Raw HTML written by the user —
    // including tags that copy generated class names — is never protected
    // and is escaped by parseInline.
    html = parseCodeBlocks(html, protect);      // Code blocks first to protect content
    html = parseTables(html, protect);          // Tables
    html = parseHeaders(html, protect);         // Headers
    // Blockquotes. parseBlockquotes protects each quote it generates with a
    // placeholder token: blank quoted lines and nested code/table HTML would
    // otherwise be cut up by the blank-line split in parseParagraphs, which
    // escaped the closing </blockquote> as literal text and left the quote
    // open, swallowing following content. Only generated quotes are ever
    // protected — raw <blockquote> tags in the input stay plain text and are
    // escaped by parseInline like any other user-authored HTML.
    html = parseBlockquotes(html, protect);     // Blockquotes
    html = parseTaskLists(html, protect);       // Task lists (before regular lists)
    html = parseLists(html, protect);           // Lists
    html = parseHorizontalRules(html, protect); // Horizontal rules
    html = parseParagraphs(html);               // Paragraphs last
    // Restore code blocks only after paragraph parsing: parseParagraphs
    // splits on blank lines, which would cut through multiline code content
    html = restoreBlockTokens(html, protectedBlocks); // Restore code blocks

    // Sanitize the final HTML through a strict allowlist
    html = sanitizeHTML(html);

    // Cache the result
    cache.set(markdown, html);

    return html;
  }

  /**
   * Clear the cache
   */
  function clearCache() {
    cache.clear();
  }

  /**
   * Get cache statistics
   * @returns {Object} Cache stats
   */
  function getCacheStats() {
    return {
      size: cache.size,
      maxSize: cache.maxSize
    };
  }

  // Public API
  return {
    parse: parse,
    clearCache: clearCache,
    getCacheStats: getCacheStats,
    escapeHTML: escapeHTML,
    sanitizeHTML: sanitizeHTML
  };
})();

// Export to global scope
window.MarkdownParser = MarkdownParser;