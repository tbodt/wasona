import yaml from "js-yaml";
import { compile } from "@mdx-js/mdx";
import remarkGfm from "remark-gfm";
import remarkSmartypants from "remark-smartypants";
import { fromHtml } from "hast-util-from-html";

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;
const CONTENT_PROPS = new Set(["sp", "sl", "m", "text"]);

export const DEFAULT_KALAMA =
  process.env.PUBLIC_KALAMA_BASE ??
  "https://raw.githubusercontent.com/wasona/kalama/main";

export const stripAstroComponent = (src) =>
  src
    .replace(FRONTMATTER_RE, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<([a-zA-Z0-9]+)\s*\r?\n\s*>/g, "<$1>")
    .replace(/\r?\n[ \t]*(<\/(?:td|th)>)/g, "$1")
    .trim();

const toKebab = (s) => s.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();

const escText = (s) =>
  s
    .replace(/[\\#*_`$<>@\[\]~]/g, "\\$&")
    .replaceAll("//", "\\/\\/")
    .replace(/^([=+\-])/gm, "\\$1");

const typstStr = (s) =>
  `"${String(s)
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t")}"`;

const toTypstVal = (v) => {
  if (v == null) return "none";
  if (typeof v === "boolean" || typeof v === "number") return String(v);
  if (typeof v === "string") return typstStr(v);
  if (Array.isArray(v)) {
    return v.length === 1 ? `(${toTypstVal(v[0])},)` : `(${v.map(toTypstVal).join(", ")})`;
  }
  const entries = Object.entries(v).filter(([, x]) => x !== undefined);
  if (entries.length === 0) return "(:)";
  return `(${entries
    .map(([k, x]) => {
      const key = toKebab(k);
      return `${/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(key) ? key : typstStr(key)}: ${toTypstVal(x)}`;
    })
    .join(", ")})`;
};

const T = (typst) => ({ typst });

const flat = (c) =>
  (Array.isArray(c) ? c : [c])
    .flat(Infinity)
    .filter((x) => x != null && typeof x !== "boolean");

const inline = (c) =>
  flat(c)
    .map((x) => (x?.typst !== undefined ? x.typst : escText(String(x))))
    .join("");

const htmlToContent = (html) => {
  const toNode = (n) =>
    n.type === "text"
      ? n.value
      : n.type === "element"
        ? createElement(n.tagName, { ...n.properties, children: n.children.map(toNode) })
        : null;
  return `[${inline(fromHtml(html, { fragment: true }).children.map(toNode))}]`;
};

const list = (marker) => ({ children }) =>
  T(
    flat(children)
      .filter((x) => x?.li !== undefined)
      .map((x) => `${marker} ${x.li.replace(/\n/g, "\n  ")}`)
      .join("\n"),
  );

const htmlComponents = {
  h1: ({ children }) => T(`= ${inline(children).trim()}`),
  h2: ({ children }) => T(`== ${inline(children).trim()}`),
  h3: ({ children }) => T(`=== ${inline(children).trim()}`),
  p: ({ children }) => T(inline(children).trim()),
  strong: ({ children }) => T(`#strong[${inline(children)}]`),
  b: ({ children }) => T(`#strong[${inline(children)}]`),
  em: ({ children }) => T(`#emph[${inline(children)}]`),
  i: ({ children }) => T(`#emph[${inline(children)}]`),
  u: ({ children }) => T(`#underline[${inline(children)}]`),
  ul: list("-"),
  ol: list("+"),
  li: ({ children }) => ({ li: inline(children).trim() }),
  a: ({ href = "", children }) => T(`#std.link(${typstStr(href)})[${inline(children)}]`),
  br: () => T("\\ "),
  hr: () => T("#line(length: 100%)"),
  span: ({ style = "", children }) =>
    T(String(style).includes("--grey-1") ? `#text(fill: gray)[${inline(children)}]` : inline(children)),
  img: ({ src = "", alt = "" }) =>
    T(src.startsWith("/") ? `#image(${typstStr(`/public${src}`)})` : `#std.link(${typstStr(src)})[${escText(alt || src)}]`),
  table: ({ children }) => {
    const rows = flat(children).filter((x) => x?.row);
    const cols = Math.max(1, ...rows.map((r) => r.row.length));
    const body = rows.map(({ row }) =>
      row.every((c) => c.header)
        ? `  table.header(${row.map((c) => c.cell).join(", ")}),`
        : `  ${row.map((c) => c.cell).join(", ")},`,
    );
    return T(`#table(\n  columns: ${cols},\n${body.join("\n")}\n)`);
  },
  thead: ({ children }) => flat(children),
  tbody: ({ children }) => flat(children),
  tr: ({ children }) => ({ row: flat(children).filter((x) => x?.cell) }),
  th: ({ children }) => ({ cell: `[${inline(children).trim()}]`, header: true }),
  td: ({ children }) => ({ cell: `[${inline(children).trim()}]`, header: false }),
};

function makeComponent(name, options) {
  if (name === "PhonoExamples" && options.phonoExamplesIncludePath) {
    return () => T(`#include ${typstStr(options.phonoExamplesIncludePath)}`);
  }
  const kebab = toKebab(name);
  return ({ children, ...props } = {}) => {
    const args = Object.entries(props)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => {
        const key = toKebab(k);
        return `${key}: ${CONTENT_PROPS.has(key) && typeof v === "string" ? htmlToContent(v) : toTypstVal(v)}`;
      });
    const items = flat(children).filter((x) => !(typeof x === "string" && !x.trim()));
    let call;
    if (items.length === 0) {
      call = `#${kebab}(${args.join(", ")})`;
    } else {
      const argPart = args.length ? `(${args.join(", ")})` : "";
      call = items.every((x) => x?.typst !== undefined)
        ? `#${kebab}${argPart}[\n${items.map((x) => x.typst.trim()).join("\n").replace(/^/gm, "  ")}\n]`
        : `#${kebab}${argPart}[${inline(children)}]`;
    }
    return name === "Audio" && props.td ? { cell: `[${call}]`, header: false } : T(call);
  };
}

const stripImportsAndCollect = (names) => () => (tree) => {
  const walk = (n) => {
    if ((n.type === "mdxJsxFlowElement" || n.type === "mdxJsxTextElement") && /^[A-Z]/.test(n.name ?? "")) {
      names.add(n.name);
    }
    if (Array.isArray(n.children)) {
      n.children = n.children.filter((c) => c.type !== "mdxjsEsm");
      n.children.forEach(walk);
    }
  };
  walk(tree);
};

const createElement = (type, props = {}) =>
  typeof type === "function"
    ? type(props)
    : htmlComponents[type]?.(props) ?? T(inline(props.children));

const jsxRuntime = { Fragment: ({ children }) => flat(children), jsx: createElement, jsxs: createElement };

export async function renderMdxToTypst(source, options = {}) {
  const match = FRONTMATTER_RE.exec(source);
  const frontmatter = match ? (yaml.load(match[1]) ?? {}) : {};
  const body = match ? source.slice(match[0].length) : source;
  const names = new Set();

  const compiled = await compile(body, {
    outputFormat: "function-body",
    remarkPlugins: [remarkGfm, remarkSmartypants, stripImportsAndCollect(names)],
  });

  const components = { ...htmlComponents };
  for (const name of names) components[name] = makeComponent(name, options);

  const { default: MDXContent } = new Function("__jsx__", "frontmatter", "KALAMA", String(compiled))(
    jsxRuntime,
    frontmatter,
    options.kalama ?? DEFAULT_KALAMA,
  );

  const out = [];
  if (frontmatter.title) out.push(`= ${escText(String(frontmatter.title))}`);
  for (const item of flat(MDXContent({ components }))) {
    if (typeof item === "string" && !item.trim()) continue;
    out.push(item?.typst !== undefined ? item.typst : escText(String(item)));
  }
  return out.join("\n\n") + "\n";
}
