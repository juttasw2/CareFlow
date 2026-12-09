import { Fragment, type ReactNode } from "react";

/**
 * Code excerpts for the presentation, cut from the real source files (imported with Vite's `?raw`),
 * so the slides always show the code as it is in the repository.
 */
export interface Excerpt {
  file: string;
  firstLine: number;
  lines: string[];
}

/**
 * The block that starts at the first line containing `start` (plus `before` lines above it, e.g. a
 * comment), up to the closing brace at the same indentation.
 */
export function excerpt(file: string, source: string, start: string, before = 0): Excerpt {
  const all = source.replace(/\r\n/g, "\n").split("\n");
  const at = all.findIndex((l) => l.includes(start));
  if (at < 0) return { file, firstLine: 1, lines: [`// "${start}" not found in ${file}`] };
  const indent = all[at].match(/^\s*/)![0];
  let end = at;
  while (end < all.length - 1 && all[end] !== `${indent}}` && all[end] !== `${indent}});`) end++;
  const from = Math.max(0, at - before);
  const lines = all.slice(from, end + 1);
  const cut = Math.min(...lines.filter((l) => l.trim()).map((l) => l.match(/^\s*/)![0].length));
  return { file, firstLine: from + 1, lines: lines.map((l) => l.slice(cut)) };
}

/** `count` lines from the first line containing `start`. */
export function lines(file: string, source: string, start: string, count: number): Excerpt {
  const all = source.replace(/\r\n/g, "\n").split("\n");
  const at = all.findIndex((l) => l.includes(start));
  if (at < 0) return { file, firstLine: 1, lines: [`// "${start}" not found in ${file}`] };
  const part = all.slice(at, at + count);
  const cut = Math.min(...part.filter((l) => l.trim()).map((l) => l.match(/^\s*/)![0].length));
  return { file, firstLine: at + 1, lines: part.map((l) => l.slice(cut)) };
}

const TOKEN =
  /(\/\/.*$|\/\*.*?\*\/|^\s*\*.*$)|("(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`|'(?:[^'\\]|\\.)*')|\b(export|function|const|let|for|of|if|return|continue|new|this|private|readonly|describe|it|null|true|false)\b|\b(\d+(?:\.\d+)?)\b|\b(C\d-(?:N?F)\d)\b/g;

function highlight(line: string): ReactNode {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of line.matchAll(TOKEN)) {
    if (m.index! > last) out.push(line.slice(last, m.index));
    const cls = m[1] ? "c-com" : m[2] ? "c-str" : m[3] ? "c-key" : m[4] ? "c-num" : "c-req";
    // Requirement IDs inside comments stay highlighted as IDs.
    if (m[1] && /C\d-N?F\d/.test(m[1])) {
      out.push(
        <span key={m.index} className="c-com">
          {m[1].split(/(C\d-N?F\d)/).map((part, i) => (i % 2 ? <span key={i} className="c-req">{part}</span> : <Fragment key={i}>{part}</Fragment>))}
        </span>,
      );
    } else {
      out.push(
        <span key={m.index} className={cls}>
          {m[0]}
        </span>,
      );
    }
    last = m.index! + m[0].length;
  }
  if (last < line.length) out.push(line.slice(last));
  return out;
}

export function CodeBlock({ ex, note }: { ex: Excerpt; note?: ReactNode }) {
  return (
    <figure className="code-block">
      <figcaption>
        <span className="code-file">{ex.file}</span>
        <span className="code-lines num">
          lines {ex.firstLine}–{ex.firstLine + ex.lines.length - 1}
        </span>
        {note && <span className="code-note">{note}</span>}
      </figcaption>
      <pre>
        {ex.lines.map((l, i) => (
          <div key={i} className="code-line">
            <span className="code-ln num">{ex.firstLine + i}</span>
            <code>{highlight(l) || " "}</code>
          </div>
        ))}
      </pre>
    </figure>
  );
}
