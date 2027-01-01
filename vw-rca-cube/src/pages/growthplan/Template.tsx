import { createElement, useState, type ChangeEvent, type CSSProperties, type ReactNode } from "react";

/**
 * Renders the planner's own markup (template.html, made by scripts/build-planner-core.mjs) against its view model.
 * Supports exactly what that markup uses: {{ path }} bindings in text and attributes, <sc-if value>, <sc-for list as>,
 * sc-camel-on-click / sc-camel-on-change, ref, and style strings.
 */
type Scope = Record<string, any>;

const lookup = (scope: Scope, path: string) => path.trim().split(".").reduce<any>((o, k) => (o == null ? undefined : o[k]), scope);
const BIND = /\{\{\s*([\w.]+)\s*\}\}/g;
const interpolate = (s: string, scope: Scope) => s.replace(BIND, (_, p) => { const v = lookup(scope, p); return v == null ? "" : String(v); });
const wholeBinding = (s: string) => { const m = s.trim().match(/^\{\{\s*([\w.]+)\s*\}\}$/); return m ? m[1] : null; };

const camel = (p: string) => (p.startsWith("--") ? p : p.replace(/-([a-z])/g, (_, c) => c.toUpperCase()));
export function css(text: string | undefined | null): CSSProperties {
  const out: Record<string, string> = {};
  for (const decl of String(text ?? "").split(";")) {
    const i = decl.indexOf(":");
    if (i < 0) continue;
    const k = decl.slice(0, i).trim(), v = decl.slice(i + 1).trim();
    if (k && v) out[camel(k)] = v;
  }
  return out as CSSProperties;
}

/** A number box that lets you type ("12." or an empty box) and only follows the model when you are not editing it. */
function LiveInput({ value, onChange, ...rest }: { value: any; onChange: (e: ChangeEvent<HTMLInputElement>) => void } & Record<string, any>) {
  const [text, setText] = useState<string | null>(null);
  return (
    <input
      {...rest}
      value={text ?? (value ?? "")}
      onChange={e => { setText(e.target.value); onChange(e); }}
      onBlur={() => setText(null)}
    />
  );
}

const ATTR: Record<string, string> = { class: "className", for: "htmlFor", colspan: "colSpan", rowspan: "rowSpan", maxlength: "maxLength", readonly: "readOnly" };

function renderNode(node: Node, scope: Scope, key: string): ReactNode {
  if (node.nodeType === 3) {
    const t = node.textContent ?? "";
    return t.includes("{{") ? interpolate(t, scope) : t;
  }
  if (node.nodeType !== 1) return null;
  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  const kids = (s: Scope) => Array.from(el.childNodes).map((c, i) => renderNode(c, s, `${key}.${i}`));

  if (tag === "sc-if") return lookup(scope, wholeBinding(el.getAttribute("value") ?? "") ?? "") ? <>{kids(scope)}</> : null;
  if (tag === "sc-for") {
    const list = lookup(scope, wholeBinding(el.getAttribute("list") ?? "") ?? "") as any[] | undefined;
    const as = el.getAttribute("as") ?? "item";
    return <>{(list ?? []).map((item, n) => <Fragment key={`${key}#${n}`}>{kids({ ...scope, [as]: item })}</Fragment>)}</>;
  }

  // a place for one of the page's own components, passed in the view model
  const slot = el.getAttribute("data-slot");
  if (slot) return <Fragment key={key}>{lookup(scope, slot)}</Fragment>;

  const props: Record<string, any> = { key };
  let onChange: any = null;
  for (const a of Array.from(el.attributes)) {
    const name = a.name;
    if (name.startsWith("hint-")) continue;
    if (name === "sc-camel-on-click") { const p = wholeBinding(a.value); props.onClick = p ? lookup(scope, p) : undefined; continue; }
    if (name === "sc-camel-on-change") { const p = wholeBinding(a.value); onChange = p ? lookup(scope, p) : undefined; continue; }
    if (name === "ref") { const p = wholeBinding(a.value); props.ref = p ? lookup(scope, p) : undefined; continue; }
    if (name === "style") { const p = wholeBinding(a.value); props.style = css(p ? lookup(scope, p) : interpolate(a.value, scope)); continue; }
    const p = wholeBinding(a.value);
    props[ATTR[name] ?? name] = p ? lookup(scope, p) : a.value.includes("{{") ? interpolate(a.value, scope) : a.value;
  }
  if (tag === "input") {
    const type = props.type ?? "text";
    if (onChange) {
      if (type === "range") return createElement("input", { ...props, onChange });
      return createElement(LiveInput as any, { ...props, onChange });
    }
    return createElement("input", { ...props, readOnly: true });
  }
  const children = kids(scope);
  return createElement(tag, props, ...(children.length ? children : []));
}

function Fragment({ children }: { children: ReactNode }) { return <>{children}</>; }

let cache: { html: string; doc: Document } | null = null;
const parse = (html: string) => {
  if (cache?.html === html) return cache.doc;
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  cache = { html, doc };
  return doc;
};

export function Template({ html, vals }: { html: string; vals: Scope }) {
  const doc = parse(html);
  return <>{Array.from(doc.body.childNodes).map((n, i) => renderNode(n, vals, `t${i}`))}</>;
}
