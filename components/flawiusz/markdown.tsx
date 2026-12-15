import type { ReactNode } from "react";
import { humanize } from "./labels";

// Bold, italics (* or _ around whole words), inline code and links. Only http(s) links
// and the app's own task and project pages become links; anything else stays text, so a
// reply cannot run script or load images. A title may hold brackets: "[Demo] Portal".
const inlinePattern = /(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|(?<![\w])_[^_\s][^_]*?_(?![\w])|`[^`]+`|\[(?:(?:[^[\]]|\[[^\]]*\])+|[^[\]]+\][^[\]]*)\]\(\/\?(?:task|project)=\d+\)|!?\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g;

export function inline(text: string): ReactNode[] {
  return humanize(text).split(inlinePattern).map((part, index) => {
    if (part.length > 4 && part.startsWith("**") && part.endsWith("**")) {
      return <strong key={index}>{inline(part.slice(2, -2))}</strong>;
    }
    if (part.length > 2 && ((part.startsWith("*") && part.endsWith("*")) || (part.startsWith("_") && part.endsWith("_")))) {
      return <em key={index}>{part.slice(1, -1)}</em>;
    }
    if (part.length > 2 && part.startsWith("`") && part.endsWith("`")) return <code key={index}>{part.slice(1, -1)}</code>;
    const page = /^\[(.+)\]\((\/\?(?:task|project)=\d+)\)$/.exec(part);
    if (page) {
      // In a new tab, so the chat stays where it is. Models drop a bracket from "[[TEST] Title](…)": give the title its own back.
      const title = /^[^[]*\]/.test(page[1]) ? `[${page[1]}` : page[1];
      return <a key={index} href={page[2]} target="_blank" rel="noopener" title="Opens in a new tab">{title}</a>;
    }
    // An image is shown as a link to it: nothing loads from a reply by itself.
    const link = /^!?\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(part);
    if (link) {
      return <a key={index} href={link[2]} target="_blank" rel="noopener noreferrer nofollow">{link[1]}</a>;
    }
    return part;
  });
}

type ListItem = { text: string; children: string[] };

const cells = (row: string) => row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim());
const isDivider = (row: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(row);

// Just enough Markdown for chat replies: paragraphs, headings, lists (one level of
// nesting), tables, code blocks, links, bold, italics and code.
export function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; start: number; items: ListItem[] } | null = null;
  let table: string[] = [];
  let code: string[] | null = null;

  const flushList = () => {
    if (!list) return;
    const items = list.items.map((item, index) => (
      <li key={index}>
        {inline(item.text)}
        {item.children.length > 0 && (
          <ul>
            {item.children.map((child, childIndex) => (
              <li key={childIndex}>{inline(child)}</li>
            ))}
          </ul>
        )}
      </li>
    ));
    blocks.push(
      list.ordered ? (
        // Keep the model's numbering when a list is interrupted, instead of restarting at 1.
        <ol key={blocks.length} start={list.start}>{items}</ol>
      ) : (
        <ul key={blocks.length}>{items}</ul>
      ),
    );
    list = null;
  };

  // Rows starting with "|": a table when the second is a divider, otherwise plain lines.
  const flushTable = () => {
    if (!table.length) return;
    if (table.length >= 2 && isDivider(table[1])) {
      const [head, , ...rows] = table;
      blocks.push(
        <div className="chat-table" key={blocks.length}>
          <table>
            <thead><tr>{cells(head).map((cell, index) => <th key={index}>{inline(cell)}</th>)}</tr></thead>
            <tbody>
              {rows.map((row, rowIndex) => (
                <tr key={rowIndex}>{cells(row).map((cell, index) => <td key={index}>{inline(cell)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
    } else {
      for (const row of table) blocks.push(<p key={blocks.length}>{inline(row)}</p>);
    }
    table = [];
  };

  const flushCode = () => {
    if (code === null) return;
    blocks.push(<pre key={blocks.length}><code>{code.join("\n")}</code></pre>);
    code = null;
  };

  for (const line of text.split("\n")) {
    if (/^\s*```/.test(line)) {
      if (code === null) {
        flushList();
        flushTable();
        code = [];
      } else flushCode();
      continue;
    }
    if (code !== null) {
      code.push(line);
      continue;
    }
    if (/^\s*\|/.test(line)) {
      flushList();
      table.push(line);
      continue;
    }
    flushTable();

    const item = /^(\s*)(?:([-*•])|(\d+)[.)])\s+(.*)$/.exec(line);
    const indented = /^\s{2,}\S/.test(line);
    const lastItem = list?.items.at(-1);

    // Indented lines under a list item belong to that item.
    if (indented && lastItem) {
      lastItem.children.push(item ? item[4] : line.trim());
      continue;
    }
    if (item) {
      const ordered = !item[2];
      if (list && list.ordered !== ordered) flushList();
      list ??= { ordered, start: ordered ? Number(item[3]) : 1, items: [] };
      list.items.push({ text: item[4], children: [] });
      continue;
    }
    // Blank lines between list items don't end the list; horizontal rules are just noise in a chat.
    if (!line.trim() || /^\s*([-*_])\1{2,}\s*$/.test(line)) continue;
    flushList();
    const heading = /^#{1,4}\s+(.*)$/.exec(line);
    if (heading) blocks.push(<p className="chat-heading" key={blocks.length}>{inline(heading[1])}</p>);
    else blocks.push(<p key={blocks.length}>{inline(line)}</p>);
  }
  // An unclosed code block still shows what it has.
  flushCode();
  flushTable();
  flushList();
  return <>{blocks}</>;
}
