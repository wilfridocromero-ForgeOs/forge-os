import { Fragment, memo, useMemo } from "react";

import { parseOrbMarkdown } from "./orbMarkdownParser";

function renderInline(nodes, keyPrefix) {
  return nodes.map((node, index) => {
    const key = `${keyPrefix}-${index}`;
    if (node.type === "strong") {
      return <strong key={key}>{renderInline(node.children, key)}</strong>;
    }
    if (node.type === "emphasis") {
      return <em key={key}>{renderInline(node.children, key)}</em>;
    }
    if (node.type === "code") return <code key={key}>{node.value}</code>;
    if (node.type === "link") {
      return <a key={key} href={node.href} target="_blank" rel="noreferrer noopener">{renderInline(node.children, key)}</a>;
    }
    return <Fragment key={key}>{node.value}</Fragment>;
  });
}

function renderBlocks(blocks, keyPrefix = "orb") {
  return blocks.map((block, index) => {
    const key = `${keyPrefix}-${block.type}-${index}`;
    if (block.type === "heading") {
      const Heading = `h${block.level}`;
      return <Heading key={key}>{renderInline(block.content, key)}</Heading>;
    }
    if (block.type === "code-block") {
      return <pre key={key} data-language={block.language || undefined}><code>{block.value}</code></pre>;
    }
    if (block.type === "rule") return <hr key={key} />;
    if (block.type === "table") {
      const alignment = (column) => block.align[column] ? { textAlign: block.align[column] } : undefined;
      return <div key={key} className="orb-markdown-table" role="region" aria-label="Tabla" tabIndex={0}>
        <table>
          <thead><tr>{block.header.map((cell, column) => <th key={column} scope="col" style={alignment(column)}>{renderInline(cell, `${key}-h${column}`)}</th>)}</tr></thead>
          <tbody>{block.rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, column) => <td key={column} style={alignment(column)}>{renderInline(cell, `${key}-${rowIndex}-${column}`)}</td>)}</tr>)}</tbody>
        </table>
      </div>;
    }
    if (block.type === "blockquote") {
      return <blockquote key={key}>{renderBlocks(block.children, key)}</blockquote>;
    }
    if (block.type === "ordered-list" || block.type === "unordered-list") {
      const List = block.type === "ordered-list" ? "ol" : "ul";
      return <List key={key}>{block.items.map((item, itemIndex) => {
        const itemKey = `${key}-item-${itemIndex}`;
        return <li key={itemKey}><span>{renderInline(item.content, itemKey)}</span>{renderBlocks(item.children, itemKey)}</li>;
      })}</List>;
    }
    return <p key={key}>{renderInline(block.content, key)}</p>;
  });
}

// Parsing is keyed on the source text: unchanged messages are neither
// re-rendered nor re-parsed while another message streams.
function OrbMarkdown({ children }) {
  const blocks = useMemo(() => parseOrbMarkdown(children), [children]);
  return renderBlocks(blocks);
}

export default memo(OrbMarkdown);
