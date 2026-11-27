const BLOCK_START = /^(?:#{1,3}\s+|```|>\s?|\s*(?:[-+*]|\d+[.)])\s+)/;

export function safeOrbHref(value) {
  try {
    const url = new URL(value, "https://orvesen.invalid");
    return ["http:", "https:", "mailto:"].includes(url.protocol)
      ? value
      : null;
  } catch {
    return null;
  }
}

function textNode(value) {
  return { type: "text", value };
}

function findLinkEnd(source, startIndex) {
  let nested = 0;
  for (let index = startIndex; index < source.length; index += 1) {
    if (source[index] === "(") nested += 1;
    if (source[index] !== ")") continue;
    if (nested === 0) return index;
    nested -= 1;
  }
  return -1;
}

export function parseOrbInline(value) {
  const source = String(value || "");
  const nodes = [];
  let plain = "";
  let index = 0;

  const flushPlain = () => {
    if (plain) nodes.push(textNode(plain));
    plain = "";
  };

  while (index < source.length) {
    if (source[index] === "`") {
      const end = source.indexOf("`", index + 1);
      if (end > index + 1) {
        flushPlain();
        nodes.push({ type: "code", value: source.slice(index + 1, end) });
        index = end + 1;
        continue;
      }
    }

    if (source.startsWith("**", index)) {
      const end = source.indexOf("**", index + 2);
      if (end > index + 2) {
        flushPlain();
        nodes.push({
          type: "strong",
          children: parseOrbInline(source.slice(index + 2, end)),
        });
        index = end + 2;
        continue;
      }
    }

    if (source[index] === "*") {
      const end = source.indexOf("*", index + 1);
      if (end > index + 1) {
        flushPlain();
        nodes.push({
          type: "emphasis",
          children: parseOrbInline(source.slice(index + 1, end)),
        });
        index = end + 1;
        continue;
      }
    }

    if (source[index] === "[") {
      const labelEnd = source.indexOf("](", index + 1);
      const hrefEnd = labelEnd >= 0
        ? findLinkEnd(source, labelEnd + 2)
        : -1;
      if (labelEnd > index + 1 && hrefEnd > labelEnd + 2) {
        const label = source.slice(index + 1, labelEnd);
        const href = safeOrbHref(source.slice(labelEnd + 2, hrefEnd));
        flushPlain();
        nodes.push(href
          ? { type: "link", href, children: parseOrbInline(label) }
          : textNode(label));
        index = hrefEnd + 1;
        continue;
      }
    }

    plain += source[index];
    index += 1;
  }

  flushPlain();
  return nodes;
}

const RULE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const TABLE_SEPARATOR = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;

// Splits a table row on unescaped pipes, ignoring the optional outer pipes.
function tableCells(line) {
  const trimmed = line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "");
  const cells = [];
  let current = "";
  for (let index = 0; index < trimmed.length; index += 1) {
    if (trimmed[index] === "\\" && trimmed[index + 1] === "|") {
      current += "|";
      index += 1;
    } else if (trimmed[index] === "|") {
      cells.push(current.trim());
      current = "";
    } else {
      current += trimmed[index];
    }
  }
  cells.push(current.trim());
  return cells;
}

function isTableStart(lines, index) {
  return lines[index].includes("|") && index + 1 < lines.length &&
    lines[index + 1].includes("-") && TABLE_SEPARATOR.test(lines[index + 1]) &&
    tableCells(lines[index]).length === tableCells(lines[index + 1]).length;
}

function columnAlignment(cell) {
  const left = cell.startsWith(":");
  const right = cell.endsWith(":");
  if (left && right) return "center";
  if (right) return "right";
  if (left) return "left";
  return null;
}

// Cells go through parseOrbInline, so tables keep the same safe text and
// link rules as every other block. Rows are padded or trimmed to the header.
function parseTable(lines, startIndex) {
  const header = tableCells(lines[startIndex]);
  const align = tableCells(lines[startIndex + 1]).map(columnAlignment);
  const rows = [];
  let index = startIndex + 2;
  while (index < lines.length && lines[index].trim() && lines[index].includes("|")) {
    const cells = tableCells(lines[index]);
    rows.push(header.map((_, column) => parseOrbInline(cells[column] || "")));
    index += 1;
  }
  return {
    block: { type: "table", align, header: header.map((cell) => parseOrbInline(cell)), rows },
    nextIndex: index,
  };
}

function listMatch(line) {
  const match = line.match(/^(\s*)([-+*]|\d+[.)])\s+(.+)$/);
  if (!match) return null;
  return {
    indent: match[1].replace(/\t/g, "  ").length,
    ordered: /^\d/.test(match[2]),
    content: match[3],
  };
}

function parseList(lines, startIndex, baseIndent) {
  const first = listMatch(lines[startIndex]);
  const list = { type: first.ordered ? "ordered-list" : "unordered-list", items: [] };
  let index = startIndex;

  while (index < lines.length) {
    if (!lines[index].trim()) {
      let nextIndex = index;
      while (nextIndex < lines.length && !lines[nextIndex].trim()) nextIndex += 1;
      const next = nextIndex < lines.length ? listMatch(lines[nextIndex]) : null;
      const expectedOrdered = list.type === "ordered-list";
      if (
        next &&
        next.indent === baseIndent &&
        next.ordered === expectedOrdered
      ) {
        index = nextIndex;
        continue;
      }
      break;
    }

    const current = listMatch(lines[index]);
    if (!current || current.indent < baseIndent) break;

    if (current.indent > baseIndent) {
      const parent = list.items.at(-1);
      if (!parent) break;
      const nested = parseList(lines, index, current.indent);
      parent.children.push(nested.block);
      index = nested.nextIndex;
      continue;
    }

    const expectedOrdered = list.type === "ordered-list";
    if (current.ordered !== expectedOrdered) break;
    list.items.push({
      content: parseOrbInline(current.content),
      children: [],
    });
    index += 1;
  }

  return { block: list, nextIndex: index };
}

export function parseOrbMarkdown(markdown) {
  const lines = String(markdown || "").replace(/\r\n?/g, "\n").split("\n");
  const blocks = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) {
      index += 1;
      continue;
    }

    if (line.startsWith("```")) {
      const language = line.slice(3).trim();
      const codeLines = [];
      index += 1;
      while (index < lines.length && !lines[index].startsWith("```")) {
        codeLines.push(lines[index]);
        index += 1;
      }
      if (index < lines.length) index += 1;
      blocks.push({ type: "code-block", language, value: codeLines.join("\n") });
      continue;
    }

    if (RULE.test(line)) {
      blocks.push({ type: "rule" });
      index += 1;
      continue;
    }

    if (isTableStart(lines, index)) {
      const parsed = parseTable(lines, index);
      blocks.push(parsed.block);
      index = parsed.nextIndex;
      continue;
    }

    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      blocks.push({
        type: "heading",
        level: heading[1].length,
        content: parseOrbInline(heading[2]),
      });
      index += 1;
      continue;
    }

    if (/^>\s?/.test(line)) {
      const quoteLines = [];
      while (index < lines.length && /^>\s?/.test(lines[index])) {
        quoteLines.push(lines[index].replace(/^>\s?/, ""));
        index += 1;
      }
      blocks.push({ type: "blockquote", children: parseOrbMarkdown(quoteLines.join("\n")) });
      continue;
    }

    const list = listMatch(line);
    if (list) {
      const parsed = parseList(lines, index, list.indent);
      blocks.push(parsed.block);
      index = parsed.nextIndex;
      continue;
    }

    const paragraph = [line];
    index += 1;
    while (
      index < lines.length &&
      lines[index].trim() &&
      !BLOCK_START.test(lines[index]) &&
      !RULE.test(lines[index]) &&
      !isTableStart(lines, index)
    ) {
      paragraph.push(lines[index]);
      index += 1;
    }
    blocks.push({
      type: "paragraph",
      content: parseOrbInline(paragraph.join("\n")),
    });
  }

  return blocks;
}

function inlineText(nodes) {
  return nodes.map((node) => {
    if (node.type === "link") return `${inlineText(node.children)} (${node.href})`;
    if (node.children) return inlineText(node.children);
    return node.value;
  }).join("");
}

function blocksToText(blocks, depth = 0) {
  const indent = "  ".repeat(depth);
  return blocks.map((block) => {
    if (block.type === "code-block") return block.value;
    if (block.type === "rule") return "---";
    if (block.type === "blockquote") return blocksToText(block.children, depth);
    if (block.type === "table") {
      return [block.header, ...block.rows].map((row) => row.map(inlineText).join("\t")).join("\n");
    }
    if (block.type === "ordered-list" || block.type === "unordered-list") {
      return block.items.map((item, index) => {
        const marker = block.type === "ordered-list" ? `${index + 1}.` : "-";
        const nested = item.children.length ? `\n${blocksToText(item.children, depth + 1)}` : "";
        return `${indent}${marker} ${inlineText(item.content)}${nested}`;
      }).join("\n");
    }
    return inlineText(block.content);
  }).join(depth ? "\n" : "\n\n");
}

// Readable plain text of an Orb answer (no markdown syntax), used for copying.
export function orbMarkdownToPlainText(markdown) {
  return blocksToText(parseOrbMarkdown(markdown)).trim();
}
