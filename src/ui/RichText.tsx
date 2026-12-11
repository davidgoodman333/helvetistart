// The assistant's light formatting, as React elements (never HTML).

/** **bold** inside a line; everything else stays plain text. */
function inlineMarks(text: string): React.ReactNode[] {
  return text
    .split(/(\*\*[^*]+\*\*)/g)
    .filter(Boolean)
    .map((part, i) =>
      part.length > 4 && part.startsWith("**") && part.endsWith("**") ? (
        <strong key={i}>{part.slice(2, -2)}</strong>
      ) : (
        part
      ),
    );
}

/**
 * The assistant's light formatting: paragraphs, "- " bullets, "1. " numbered
 * lists and **bold**. It builds React elements only, never HTML, so nothing the
 * model writes can inject markup into the page.
 */
export default function RichText({ text }: { text: string }) {
  const blocks: React.ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (!list) return;
    const items = list.items.map((item, i) => <li key={i}>{inlineMarks(item)}</li>);
    blocks.push(list.ordered ? <ol key={blocks.length}>{items}</ol> : <ul key={blocks.length}>{items}</ul>);
    list = null;
  };
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const bullet = line.match(/^[-*•]\s+(.*)$/);
    const numbered = line.match(/^\d+[.)]\s+(.*)$/);
    const item = bullet?.[1] ?? numbered?.[1];
    if (item !== undefined) {
      if (list && list.ordered !== Boolean(numbered)) flush();
      list ??= { ordered: Boolean(numbered), items: [] };
      list.items.push(item);
      continue;
    }
    flush();
    // Headings aren't asked for; if one slips through, show it as plain bold text.
    if (line) blocks.push(<p key={blocks.length}>{inlineMarks(line.replace(/^#+\s*/, ""))}</p>);
  }
  flush();
  return <div className="rich-text">{blocks}</div>;
}
